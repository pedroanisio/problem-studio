// POST /problems/:id/reconcile — the reconciliation run (ADR-0027, A5).
// GET  /problems/:id/conformance-findings — what it found, and when.
//
// A4 built `deriveConformance` and left it a pure function with nothing calling
// it. A detector nobody runs is a detector that does not exist.
//
// One pass, four acts:
//   1. LOAD the problem's record — the same shape the sweep loads, because the
//      derivation reasons over the same graph.
//   2. DERIVE (pure, A4). Every divergence keyed by A1's law id.
//   3. PLAN (pure, A5). What may be DONE about each — a different and more
//      dangerous question than what has diverged, because this acts on
//      epistemic state and a false positive demotes real knowledge.
//   4. RECORD, and under the enforcing posture, ACT. Every action routes through
//      A3's audit helper and A2's counters, so a reconciliation action is as
//      visible as a refusal.
//
// **Report-only is the default (decision I1).** Enforcement additionally
// requires the OPERATOR to have set RECONCILE_ENFORCE_ENABLED: it is not a
// client's decision to make. A request for enforcement the server has not
// enabled is REFUSED rather than downgraded — a 200 reading `acted: 0` would let
// a caller conclude the ledger was clean when nothing had been enforced at all,
// which is precisely the lie this plan exists to remove.
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { currentDb } from "../../generated/db.js";
import {
  claimRelationships,
  claims,
  conformanceFindings,
  evidence,
  justificationSets,
  problems,
  sessionAssessments,
  verifications,
} from "../../generated/db/schema.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { withRequestTenant, enforceTenant } from "../../generated/middleware/tenant.js";
import { openapi } from "../../generated/openapi.js";
import { Errors } from "../errors/factories.js";
import { validationErrorFromZod, validationErrorFromRules } from "../errors/validation.js";
import { deriveConformance, type ConformanceRecord } from "../../domain/conformance.js";
import { planReconciliation, type ReconcileAction, type ReconcilePosture } from "../../domain/reconcile.js";
import { LAW_REGISTRY, lawById, type LawId } from "../../domain/laws.js";
import { recordSystemClaimMutation } from "../audit/system-audit.js";
import { metrics, log } from "../../generated/middleware/observability.js";
import { ANY, WRITE_ROLES, READ_ROLES, registerPolicies, routePreamble } from "../route-helpers.js";

const bodySchema = z
  .object({ posture: z.enum(["report", "enforce"]).optional() })
  .strict();

/** Enforcement is an OPERATOR switch, never a request parameter alone. */
export function enforcementEnabled(): boolean {
  const raw = process.env.RECONCILE_ENFORCE_ENABLED;
  return raw === "1" || raw === "true";
}

/**
 * The run itself, independent of HTTP.
 *
 * Extracted so the scheduled worker (ADR-0030) executes EXACTLY this and not a
 * parallel implementation. A second copy would drift, and the drift would be
 * between what a caller sees and what runs unattended — the worst place for it.
 *
 * The caller establishes the tenant transaction context; this uses the ambient
 * one. Load, derive, plan and write all happen inside it, so the derivation sees
 * a consistent snapshot and its findings commit atomically with the actions they
 * describe.
 */
export interface ReconcileRunSummary {
  readonly problemId: string;
  readonly posture: ReconcilePosture;
  readonly ranAt: string;
  readonly checked: number;
  readonly divergent: number;
  readonly acted: number;
  readonly resolved: number;
  readonly findings: ReadonlyArray<Record<string, unknown>>;
}

export async function runReconciliation(
  problemId: string,
  tenantIdHint: string | null = null,
  posture: ReconcilePosture = "report",
): Promise<ReconcileRunSummary> {
  return runReconciliationCore(problemId, tenantIdHint, posture);
}

async function reconcileProblem(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "ReconcileProblem");
  const problemId = (req.params as { id: string }).id;
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  const posture: ReconcilePosture = parsed.data.posture ?? "report";

  if (posture === "enforce" && !enforcementEnabled()) {
    // Refused, never downgraded. See the module header.
    const message =
      "reconciliation enforcement is not enabled on this server: set RECONCILE_ENFORCE_ENABLED=1 "
      + "to allow a run to demote or quarantine. Until then the run is report-only — and it says so "
      + "rather than returning a clean-looking result it did not earn (decision I1).";
    throw validationErrorFromRules(message, [message], {
      path: "/posture",
      rule: "reconcile-enforcement-disabled",
      value: "enforce",
      remediation: { action: "abandon" },
    });
  }

  const summary = await withRequestTenant(req, () =>
    runReconciliationCore(
      problemId,
      (req.tenant as { tenantId?: string } | undefined)?.tenantId ?? null,
      posture,
    ),
  );
  return reply.code(200).send(summary);
}

async function runReconciliationCore(
  problemId: string,
  assertTenantId: string | null,
  posture: ReconcilePosture,
): Promise<ReconcileRunSummary> {
  const now = new Date();

  const loaded = await (async () => {
    const db = ANY(currentDb());
    const problemRows = await db.select().from(problems).where(eq(problems.id, problemId)).limit(1);
    if (!problemRows.length) throw Errors.notFound({ resource: "Problem", id: problemId });
    if (assertTenantId !== null && String(problemRows[0].tenantId) !== assertTenantId) {
      throw Errors.notFound({ resource: "Problem", id: problemId });
    }

    const claimRows = await db.select().from(claims).where(eq(claims.problemId, problemId));
    const claimIds = new Set((claimRows as Array<Record<string, unknown>>).map((c) => String(c.id)));
    const relationshipRows = await db
      .select()
      .from(claimRelationships)
      .where(eq(claimRelationships.problemId, problemId));
    const justificationRows = await db
      .select()
      .from(justificationSets)
      .where(eq(justificationSets.problemId, problemId));
    const evidenceRows = await db.select().from(evidence).where(eq(evidence.problemId, problemId));
    // Verifications and assessments are claim-scoped, not problem-scoped, so
    // they are narrowed to this problem's claims in memory rather than by a
    // WHERE the schema cannot express.
    const verificationRows = (await db.select().from(verifications)) as Array<Record<string, unknown>>;
    const assessmentRows = (await db.select().from(sessionAssessments)) as Array<Record<string, unknown>>;
    const openFindings = await db
      .select()
      .from(conformanceFindings)
      .where(and(eq(conformanceFindings.problemId, problemId), isNull(conformanceFindings.resolvedAt)));

    return {
      tenantId: String(problemRows[0].tenantId),
      claims: claimRows as Array<Record<string, unknown>>,
      claimIds,
      relationships: relationshipRows as Array<Record<string, unknown>>,
      justificationSets: justificationRows as Array<Record<string, unknown>>,
      evidence: evidenceRows as Array<Record<string, unknown>>,
      verifications: verificationRows.filter((v) => claimIds.has(String(v.claimId))),
      sessionAssessments: assessmentRows.filter((a) => claimIds.has(String(a.claimId))),
      openFindings: openFindings as Array<Record<string, unknown>>,
    };
  })();

  // ── Act 2: derive (pure) ────────────────────────────────────────────────
  const record: ConformanceRecord = {
    claims: loaded.claims.map((c) => ({
      id: String(c.id),
      qualityStatus: String(c.qualityStatus),
      lifecyclePhase: c.lifecyclePhase == null ? null : String(c.lifecyclePhase),
      quarantined: c.quarantined === true,
      minStrength: c.minStrength == null ? null : String(c.minStrength),
    })),
    evidence: loaded.evidence.map((e) => ({
      id: String(e.id),
      claimId: String(e.claimId),
      evidenceType: e.evidenceType == null ? null : String(e.evidenceType),
      strength: e.strength == null ? null : String(e.strength),
      lifecycle: e.lifecycle == null ? null : String(e.lifecycle),
      supports: e.supports === true,
    })),
    verifications: loaded.verifications.map((v) => ({
      id: String(v.id),
      claimId: String(v.claimId),
      result: v.result === true,
    })),
    relationships: loaded.relationships.map((r) => ({
      id: String(r.id),
      fromClaimId: String(r.fromClaimId),
      toClaimId: String(r.toClaimId),
      type: String(r.type),
      // Explicit null, never undefined: the column IS loaded here, so an empty
      // one is a real divergence rather than an unasked question.
      frameSessionId: r.frameSessionId == null ? null : String(r.frameSessionId),
    })),
    justificationSets: loaded.justificationSets.map((j) => ({
      id: String(j.id),
      claimId: String(j.claimId),
      members: (Array.isArray(j.members) ? j.members : []).map(String),
      frameSessionId: j.frameSessionId == null ? null : String(j.frameSessionId),
    })),
    sessionAssessments: loaded.sessionAssessments.map((a) => ({
      id: String(a.id),
      frameSessionId: String(a.frameSessionId),
      claimId: String(a.claimId),
      disposition: String(a.disposition),
    })),
  };

  const findings = deriveConformance(record);
  const plan = planReconciliation(findings, posture);

  // ── Act 4: record, and act ──────────────────────────────────────────────
  const statusByClaim = new Map(loaded.claims.map((c) => [String(c.id), String(c.qualityStatus)]));
  const quarantinedByClaim = new Map(loaded.claims.map((c) => [String(c.id), c.quarantined === true]));
  const key = (a: { law: string; rule: string; subjectType: string; subjectId: string }) =>
    `${a.law} ${a.rule} ${a.subjectType} ${a.subjectId}`;
  const openByKey = new Map(
    loaded.openFindings.map((f) => [
      key({
        law: String(f.law),
        rule: String(f.rule),
        subjectType: String(f.subjectType),
        subjectId: String(f.subjectId),
      }),
      f,
    ]),
  );
  const derivedKeys = new Set(plan.map(key));

  const recorded: Array<Record<string, unknown>> = [];
  let acted = 0;

  await (async () => {
    const db = ANY(currentDb());

    for (const action of plan) {
      countFinding(action);
      const existing = openByKey.get(key(action));

      if (existing) {
        // Already open. `observedAt` is deliberately NOT bumped: the age of a
        // divergence is the whole point of persisting it.
        if (String(existing.action) !== action.action) {
          await db
            .update(conformanceFindings)
            .set({ action: action.action, updatedAt: now })
            .where(eq(conformanceFindings.id, String(existing.id)));
        }
        recorded.push({ ...existing, action: action.action });
      } else {
        const row = {
          id: randomUUID(),
          tenantId: loaded.tenantId,
          problemId,
          law: action.law,
          rule: action.rule,
          subjectType: action.subjectType,
          subjectId: action.subjectId,
          affectedClaimId: action.affectedClaimId,
          detail: action.detail,
          observed: action.observed,
          action: action.action,
          observedAt: now,
          resolvedAt: null,
          createdAt: now,
          updatedAt: now,
          version: 1,
        };
        await db.insert(conformanceFindings).values(row);
        recorded.push(row);
      }

      if (action.action === "demoted" && action.affectedClaimId !== null) {
        const from = statusByClaim.get(action.affectedClaimId) ?? null;
        await db
          .update(claims)
          .set({ qualityStatus: "OPN", updatedAt: now })
          .where(eq(claims.id, action.affectedClaimId));
        await recordSystemClaimMutation(
          {
            claimId: action.affectedClaimId,
            tenantId: loaded.tenantId,
            actor: "reconcile",
            axis: "quality",
            law: action.law,
            previousQualityStatus: from,
            newQualityStatus: "OPN",
            reason: `reconciliation (${action.rule}): ${action.detail}`,
            metadata: { problemId, subjectType: action.subjectType, subjectId: action.subjectId, trigger: "reconcile" },
            changedAt: now,
          },
          db as never,
        );
        await enqueueEvent(
          "ClaimDemoted",
          { claimId: action.affectedClaimId, problemId, from, to: "OPN", causes: [action.subjectId], trigger: "reconcile" },
          loaded.tenantId,
          db,
        );
        acted += 1;
      }

      if (action.action === "quarantined" && action.affectedClaimId !== null) {
        const wasQuarantined = quarantinedByClaim.get(action.affectedClaimId) ?? null;
        await db
          .update(claims)
          .set({ quarantined: true, updatedAt: now })
          .where(eq(claims.id, action.affectedClaimId));
        // A7: this branch shipped in A5 with no audit row — the same hole
        // ADR-0026 closed for the sweep, reopened three steps later by the very
        // plan that closed it. The file-level parity scan could not see it
        // (the demotion branch above calls the helper, so the file passes);
        // the behavioural test is what pins it.
        await recordSystemClaimMutation(
          {
            claimId: action.affectedClaimId,
            tenantId: loaded.tenantId,
            actor: "reconcile",
            axis: "quarantine",
            law: action.law,
            previousQuarantined: wasQuarantined,
            newQuarantined: true,
            reason: `reconciliation (${action.rule}): ${action.detail}`,
            metadata: { problemId, subjectType: action.subjectType, subjectId: action.subjectId, trigger: "reconcile" },
            changedAt: now,
          },
          db as never,
        );
        acted += 1;
      }
    }

    // A divergence the run no longer derives is CLOSED, never deleted: the
    // record that it happened is the point. Without this the open-finding count
    // only ever grows and stops meaning anything.
    for (const [k, row] of openByKey) {
      if (derivedKeys.has(k)) continue;
      await db
        .update(conformanceFindings)
        .set({ resolvedAt: now, updatedAt: now })
        .where(eq(conformanceFindings.id, String(row.id)));
    }
  })();

  return {

    problemId,
    posture,
    ranAt: now.toISOString(),
    checked: LAW_REGISTRY ? Object.keys(LAW_REGISTRY).length : 0,
    divergent: plan.length,
    acted,
    resolved: [...openByKey.keys()].filter((k) => !derivedKeys.has(k)).length,
    findings: plan.map((a) => ({
      law: a.law,
      rule: a.rule,
      subjectType: a.subjectType,
      subjectId: a.subjectId,
      affectedClaimId: a.affectedClaimId,
      detail: a.detail,
      observed: a.observed,
      action: a.action,
    })),
  };
}


/**
 * A2's idiom, for the derivation side: a finding is as countable as a refusal.
 * Wrapped so a broken metrics backend can never turn a reconciliation run into a
 * fault — telemetry observes the contract, it never shapes it.
 */
function countFinding(action: ReconcileAction): void {
  try {
    const law = lawById(action.law)?.metric ?? "unknown";
    metrics
      .counter(
        "frame_conformance_findings_total",
        "Conformance divergences derived by a reconciliation run, by law, rule and action (ADR-0027).",
      )
      .inc({ law, rule: action.rule, action: action.action });
    log.info(
      {
        event: "conformance.finding",
        law: action.law,
        rule: action.rule,
        subjectType: action.subjectType,
        subjectId: action.subjectId,
        affectedClaimId: action.affectedClaimId,
        action: action.action,
      },
      "conformance.finding",
    );
  } catch {
    /* telemetry observes the contract; it never shapes it */
  }
}

async function listFindings(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "ListConformanceFindings");
  const problemId = (req.params as { id: string }).id;
  const query = z
    .object({ state: z.enum(["open", "resolved", "all"]).optional() })
    .strict()
    .safeParse(req.query ?? {});
  if (!query.success) throw validationErrorFromZod(query.error);
  const state = query.data.state ?? "all";

  const items = await withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    const problemRows = await db.select().from(problems).where(eq(problems.id, problemId)).limit(1);
    if (!problemRows.length) throw Errors.notFound({ resource: "Problem", id: problemId });
    enforceTenant(String(problemRows[0].tenantId), req.tenant as NonNullable<typeof req.tenant>);

    const rows = await db
      .select()
      .from(conformanceFindings)
      .where(eq(conformanceFindings.problemId, problemId))
      .orderBy(asc(conformanceFindings.observedAt));
    return (rows as Array<Record<string, unknown>>).filter((r) =>
      state === "open" ? r.resolvedAt == null : state === "resolved" ? r.resolvedAt != null : true,
    );
  });

  return reply.code(200).send({
    problemId,
    state,
    items: items.map((r) => ({
      id: String(r.id),
      problemId: String(r.problemId),
      law: String(r.law),
      rule: String(r.rule),
      subjectType: String(r.subjectType),
      subjectId: String(r.subjectId),
      affectedClaimId: (r.affectedClaimId ?? null) as string | null,
      detail: String(r.detail),
      observed: (r.observed ?? null) as string | null,
      action: String(r.action),
      observedAt: new Date(r.observedAt as string).toISOString(),
      resolvedAt: r.resolvedAt == null ? null : new Date(r.resolvedAt as string).toISOString(),
    })),
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  paths["/problems/{id}/reconcile"] = {
    post: {
      operationId: "ReconcileProblem",
      summary: "Reconcile stored state against what the record supports",
      description:
        "ADR-0027 (A5). Derives every place where this problem's stored state disagrees with what "
        + "its record supports (ADR-0026's `deriveConformance`, keyed by the law ids at GET "
        + "/frame/laws), records each divergence as a conformance finding, and — under the "
        + "enforcing posture only — acts on it. REPORT-ONLY BY DEFAULT (decision I1): the "
        + "derivation acts on epistemic state and a false positive demotes real knowledge. "
        + "`posture: 'enforce'` additionally requires the OPERATOR to have set "
        + "RECONCILE_ENFORCE_ENABLED; asking for it otherwise is REFUSED (422) rather than "
        + "downgraded, because a 200 reading `acted: 0` would look like a clean ledger. "
        + "Enforcement demotes an unsupported claim to OPN (never RFT — unsupported is not false), "
        + "quarantines a claim whose SUPPORT is inadmissible, and takes no action on a cycle, where "
        + "no member is more guilty than any other. Every action writes an audit row with "
        + "systemActor 'reconcile' and increments frame_conformance_findings_total. Idempotent: a "
        + "second run over a repaired ledger reports zero and closes the findings it no longer "
        + "derives.",
      tags: ["Problem"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: false,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                posture: {
                  type: "string",
                  enum: ["report", "enforce"],
                  default: "report",
                  description:
                    "'report' (default) records divergences and changes nothing. 'enforce' also "
                    + "demotes/quarantines, and is refused unless RECONCILE_ENFORCE_ENABLED is set.",
                },
              },
              additionalProperties: false,
            },
          },
        },
      },
      responses: {
        "200": {
          description: "The run: what was checked, what diverged, and what was done about it.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  problemId: { type: "string" },
                  posture: { type: "string", enum: ["report", "enforce"] },
                  ranAt: { type: "string", format: "date-time" },
                  checked: { type: "integer", description: "Laws in the registry at run time." },
                  divergent: { type: "integer" },
                  acted: { type: "integer", description: "Claims demoted or quarantined. Always 0 under 'report'." },
                  resolved: { type: "integer", description: "Open findings this run no longer derives, now closed." },
                  findings: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        law: { type: "string" },
                        rule: { type: "string" },
                        subjectType: { type: "string", enum: ["claim", "justificationSet", "claimRelationship"] },
                        subjectId: { type: "string" },
                        affectedClaimId: {
                          type: ["string", "null"],
                          description: "The claim a run can act on. Null for a cycle.",
                        },
                        detail: { type: "string" },
                        observed: { type: ["string", "null"] },
                        action: { type: "string", enum: ["reported", "demoted", "quarantined"] },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        "404": { description: "Unknown problem." },
        "422": { description: "Invalid posture, or enforcement requested while disabled." },
      },
    },
  };

  paths["/problems/{id}/conformance-findings"] = {
    get: {
      operationId: "ListConformanceFindings",
      summary: "Conformance findings for a problem, open and historical",
      description:
        "ADR-0027 (A5). What reconciliation has found, with `observedAt` (first seen, never bumped) "
        + "and `resolvedAt` (closed when a later run no longer derives it) — so 'how long has this "
        + "been wrong' is answerable. Findings are written ONLY by a reconciliation run: there is no "
        + "route that creates or deletes one, because a writer able to delete a finding could erase "
        + "the evidence of its own divergence.",
      tags: ["Problem"],
      parameters: [
        { name: "id", in: "path", required: true, schema: { type: "string" } },
        {
          name: "state",
          in: "query",
          required: false,
          schema: { type: "string", enum: ["open", "resolved", "all"], default: "all" },
        },
      ],
      responses: {
        "200": {
          description: "Findings, oldest first.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  problemId: { type: "string" },
                  state: { type: "string", enum: ["open", "resolved", "all"] },
                  items: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        id: { type: "string" },
                        problemId: { type: "string" },
                        law: { type: "string" },
                        rule: { type: "string" },
                        subjectType: { type: "string" },
                        subjectId: { type: "string" },
                        affectedClaimId: { type: ["string", "null"] },
                        detail: { type: "string" },
                        observed: { type: ["string", "null"] },
                        action: { type: "string", enum: ["reported", "demoted", "quarantined"] },
                        observedAt: { type: "string", format: "date-time" },
                        resolvedAt: { type: ["string", "null"], format: "date-time" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        "404": { description: "Unknown problem." },
      },
    },
  };
}

export function registerReconcileRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("ReconcileProblem", WRITE_ROLES);
  registerPolicies("ListConformanceFindings", READ_ROLES);
  app.post("/problems/:id/reconcile", reconcileProblem);
  app.get("/problems/:id/conformance-findings", listFindings);
  injectOpenApi();
}

export { type LawId };
