// GET /system/state — the system-state read model (ADR-0027, A6).
//
// Every piece of this existed and none of them were assembled. `GET /frame/laws`
// lists the rules and knows nothing about the ledger. `/metrics` counts refusals
// but is a Prometheus text scrape, not an answer. Conformance findings live one
// problem at a time. An operator asking whether this deployment is healthy had
// to visit three surfaces and do the join by hand — so nobody did.
//
// Four sections, and the fourth is the one that keeps the other three honest:
//
//   rules      — every law, whether it has a gate, a detector, a backstop, and
//                how often it has fired
//   ledger     — claims by quality status, quarantined, dirty, and unreviewed
//                per OPEN session
//   divergence — open conformance findings by law, and how old the oldest is
//   coverage   — which laws are NOT CHECKED AT ALL
//
// A clean ledger and an unchecked law both produce zero findings. A view that
// could not tell them apart would report a system as healthy when most of its
// rules are unenforced outside the write path — "no divergence found" over a law
// nothing checks is the same lie this project exists to remove, in a nicer
// format. So `coverage.undetected` and `divergence.uncheckedLaws` are published
// beside the counts, not left to be inferred from silence.
//
// Tenant-scoped and authenticated, unlike `/frame/laws` and `/frame/vocabulary`:
// the ledger section counts a tenant's own claims.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, eq, isNull, isNotNull } from "drizzle-orm";

import { currentDb } from "../../generated/db.js";
import { claims, conformanceFindings, frameSessions } from "../../generated/db/schema.js";
import { withRequestTenant } from "../../generated/middleware/tenant.js";
import { openapi } from "../../generated/openapi.js";
import { LAW_IDS, LAW_REGISTRY, lawCoverage, type LawId } from "../../domain/laws.js";
import { DETECTED_LAWS } from "../../domain/conformance.js";
import { metrics } from "../../generated/middleware/observability.js";
import { millis } from "../../domain/time.js";
import { ANY, READ_ROLES, registerPolicies, routePreamble } from "../route-helpers.js";

/**
 * Refusals per LAW, summed across its rules.
 *
 * Read from A2's live counter rather than from a query, because that IS where
 * the number lives — and summed by enumerating the counter's own series rather
 * than a hand-kept list of rule names, which would drift from the registry.
 */
function refusalsByLaw(): Record<string, number> {
  const totals: Record<string, number> = {};
  try {
    const metricToLaw = new Map<string, string>(LAW_IDS.map((id) => [LAW_REGISTRY[id].metric as string, id as string]));
    for (const s of metrics.counter("frame_law_refusals_total", "").series()) {
      const law = metricToLaw.get(String(s.labels.law));
      if (law === undefined) continue;
      totals[law] = (totals[law] ?? 0) + s.value;
    }
  } catch {
    /* the state view reports the ledger even when telemetry is unavailable */
  }
  return totals;
}

async function systemState(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "GetSystemState");
  const now = new Date();

  const tenantId = (req.tenant as { tenantId?: string } | undefined)?.tenantId ?? null;

  const data = await withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    // Filtered EXPLICITLY by tenant, not left to RLS.
    //
    // RLS does narrow these reads in production, but this is a tenant-WIDE
    // aggregate with no problem row to run `enforceTenant` against, so RLS would
    // be the only thing standing between one tenant's counts and another's. That
    // is the same posture ADR-0023 found the RLS proof in — isolation UNPROVEN
    // rather than broken — and a read model is a bad place to discover it. The
    // predicate and the policy now have to BOTH fail to leak.
    // A tenant predicate, always present. `tenantId` is non-null for every
    // authenticated request; the fallback exists only so a misconfigured
    // deployment fails closed (no rows) rather than open (every tenant's).
    const ownedBy = (column: never) => eq(column, tenantId ?? "\u0000no-tenant");

    const claimRows = (await db
      .select({
        id: claims.id,
        qualityStatus: claims.qualityStatus,
        quarantined: claims.quarantined,
        dirty: claims.dirty,
        dirtiedAt: claims.dirtiedAt,
        problemId: claims.problemId,
      })
      .from(claims)
      .where(ownedBy(claims.tenantId as never))) as Array<Record<string, unknown>>;

    const sessionRows = (await db
      .select({
        id: frameSessions.id,
        problemId: frameSessions.problemId,
        verdict: frameSessions.verdict,
        terminationReason: frameSessions.terminationReason,
        revalidatedAt: frameSessions.revalidatedAt,
      })
      .from(frameSessions)
      .where(ownedBy(frameSessions.tenantId as never))) as Array<Record<string, unknown>>;

    const openFindings = (await db
      .select()
      .from(conformanceFindings)
      .where(
        and(ownedBy(conformanceFindings.tenantId as never), isNull(conformanceFindings.resolvedAt)),
      )) as Array<Record<string, unknown>>;
    const resolvedFindings = (await db
      .select({ id: conformanceFindings.id })
      .from(conformanceFindings)
      .where(
        and(ownedBy(conformanceFindings.tenantId as never), isNotNull(conformanceFindings.resolvedAt)),
      )) as Array<Record<string, unknown>>;

    return { claimRows, sessionRows, openFindings, resolvedFindings };
  });

  // ── ledger ───────────────────────────────────────────────────────────────
  const byQualityStatus: Record<string, number> = {};
  let quarantined = 0;
  let dirty = 0;
  for (const c of data.claimRows) {
    const status = String(c.qualityStatus);
    byQualityStatus[status] = (byQualityStatus[status] ?? 0) + 1;
    if (c.quarantined === true) quarantined += 1;
    if (c.dirty === true) dirty += 1;
  }

  // ADR-0022: unreviewed is PER SESSION, measured against that session's own
  // watermark. Aggregating it problem-wide would restore exactly the bug ADR-0022
  // fixed — one agent's sweep silently emptying another's review queue.
  const openSessions = data.sessionRows
    // "Open" is the same test `enforceSessionBoundaryLaw` uses to decide a
    // session is CLOSING: a verdict or a termination reason ends it. There is no
    // endedAt column, and inventing a second definition of closed would let the
    // two disagree.
    .filter((s) => s.verdict == null && s.terminationReason == null)
    .map((s) => {
      const watermark = s.revalidatedAt == null ? 0 : millis(s.revalidatedAt);
      const unreviewed = data.claimRows.filter(
        (c) =>
          String(c.problemId) === String(s.problemId) &&
          c.dirtiedAt != null &&
          millis(c.dirtiedAt) >= watermark,
      ).length;
      return {
        frameSessionId: String(s.id),
        problemId: String(s.problemId),
        revalidatedAt: s.revalidatedAt == null ? null : new Date(s.revalidatedAt as string).toISOString(),
        unreviewed,
      };
    })
    .sort((a, b) => (a.frameSessionId < b.frameSessionId ? -1 : 1));

  // ── divergence ───────────────────────────────────────────────────────────
  const byLaw: Record<string, number> = {};
  let oldest: number | null = null;
  for (const f of data.openFindings) {
    const law = String(f.law);
    byLaw[law] = (byLaw[law] ?? 0) + 1;
    const at = millis(f.observedAt);
    if (oldest === null || at < oldest) oldest = at;
  }

  const uncheckedLaws = LAW_IDS.filter((id) => !DETECTED_LAWS.includes(id));
  const refusals = refusalsByLaw();
  const coverage = lawCoverage();

  return reply.code(200).send({
    ranAt: now.toISOString(),
    rules: LAW_IDS.map((id: LawId) => ({
      id,
      title: LAW_REGISTRY[id].title,
      source: LAW_REGISTRY[id].source,
      rules: LAW_REGISTRY[id].rules,
      enforcedBy: LAW_REGISTRY[id].enforcedBy,
      detector: LAW_REGISTRY[id].detector,
      backstop: LAW_REGISTRY[id].backstop,
      metric: LAW_REGISTRY[id].metric,
      /** Refusals this process has served under this law. Process-local: a
       *  restart resets it, which is what a counter means. */
      refusals: refusals[id] ?? 0,
      openFindings: byLaw[id] ?? 0,
    })),
    coverage,
    ledger: {
      claims: byQualityStatus,
      total: data.claimRows.length,
      quarantined,
      dirty,
      openSessions,
    },
    divergence: {
      openFindings: data.openFindings.length,
      resolvedFindings: data.resolvedFindings.length,
      byLaw,
      oldestObservedAt: oldest === null ? null : new Date(oldest).toISOString(),
      oldestAgeSeconds: oldest === null ? null : Math.max(0, Math.floor((now.getTime() - oldest) / 1000)),
      /** The laws that CANNOT have produced a finding, published beside the
       *  count so zero is never mistaken for clean. */
      uncheckedLaws,
    },
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  paths["/system/state"] = {
    get: {
      operationId: "GetSystemState",
      summary: "What is the state of this system, and of its rules?",
      description:
        "ADR-0027 (A6). One call joining four things that previously lived on three surfaces: the "
        + "RULES (every law from GET /frame/laws, plus how often it has refused a write in this "
        + "process), the LEDGER (claims by quality status, quarantined, dirty, and unreviewed per "
        + "OPEN session — per-session because ADR-0022 made review session-relative), the DIVERGENCE "
        + "(open conformance findings by law, and the age of the oldest — the number that separates "
        + "a fresh bug from rot), and the COVERAGE. Coverage is the section that keeps the rest "
        + "honest: a clean ledger and an unchecked law both produce zero findings, so "
        + "`coverage.undetected` and `divergence.uncheckedLaws` are published beside the counts. "
        + "Read a law's absence from the findings as UNCHECKED, never as CLEAN. Tenant-scoped and "
        + "authenticated, unlike /frame/laws.",
      tags: ["frame_core"],
      responses: {
        "200": {
          description: "The system's state and its rules' coverage.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  ranAt: { type: "string", format: "date-time" },
                  rules: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        id: { type: "string" },
                        title: { type: "string" },
                        source: { type: "string" },
                        // ADR-0034: the law's own rule identifiers — the values a
                        // refusal carries — were served and undeclared, so a
                        // schema-faithful consumer saw a law with no rules in it.
                        rules: {
                          type: "array",
                          items: { type: "string" },
                          description: "The rule ids this law decomposes into; a refusal names one of them.",
                        },
                        enforcedBy: { type: "string" },
                        detector: { type: ["string", "null"] },
                        backstop: { type: ["object", "null"] },
                        metric: { type: "string" },
                        refusals: { type: "integer", description: "Process-local; a restart resets it." },
                        openFindings: { type: "integer" },
                      },
                    },
                  },
                  coverage: {
                    type: "object",
                    properties: {
                      total: { type: "integer" },
                      withDetector: { type: "integer" },
                      withBackstop: { type: "integer" },
                      fullBackstops: {
                        type: "integer",
                        description: "Laws a database constraint holds COMPLETELY. Currently 0.",
                      },
                      undetected: { type: "array", items: { type: "string" } },
                      unbacked: { type: "array", items: { type: "string" } },
                    },
                  },
                  ledger: {
                    type: "object",
                    properties: {
                      claims: { type: "object", additionalProperties: { type: "integer" } },
                      total: { type: "integer" },
                      quarantined: { type: "integer" },
                      dirty: { type: "integer" },
                      openSessions: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            frameSessionId: { type: "string" },
                            problemId: { type: "string" },
                            revalidatedAt: { type: ["string", "null"], format: "date-time" },
                            unreviewed: { type: "integer" },
                          },
                        },
                      },
                    },
                  },
                  divergence: {
                    type: "object",
                    properties: {
                      openFindings: { type: "integer" },
                      resolvedFindings: { type: "integer" },
                      byLaw: { type: "object", additionalProperties: { type: "integer" } },
                      oldestObservedAt: { type: ["string", "null"], format: "date-time" },
                      oldestAgeSeconds: { type: ["integer", "null"] },
                      uncheckedLaws: {
                        type: "array",
                        items: { type: "string" },
                        description: "Laws no detector decides. Zero findings for these means UNCHECKED.",
                      },
                    },
                  },
                },
              },
            },
          },
        },
        "401": { description: "Unauthenticated. The ledger section is tenant data." },
      },
    },
  };
}

export function registerSystemStateRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("GetSystemState", READ_ROLES);
  app.get("/system/state", systemState);
  injectOpenApi();
}
