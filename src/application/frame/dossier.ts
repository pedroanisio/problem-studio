// HUMAN-OWNED (src/application extension zone).
//
// GET /problems/:id/dossier — the complete problem read-model in ONE call.
//
// Replaces the ~20-call fan-out a client needs to assemble a problem report
// (every scoped read + every flat resource filtered by problemId). The set of
// collections is MECHANIZED: it is derived from the entity registry — every
// frame_core entity whose table carries a `problemId` column is included — so a
// newly added problem-scoped entity appears in the dossier automatically, with
// no hand-maintained list to forget. The derived frontier is computed from the
// rows already fetched (no extra round-trip), and the bibliography is the works
// actually referenced by this problem's evidence/citations.

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq, inArray, getTableColumns } from "drizzle-orm";

import { currentDb } from "../../generated/db.js";
import { problems, works } from "../../generated/db/schema.js";
import { ENTITIES, type EntityDef } from "../crud/entities.js";
import { Errors } from "../errors/factories.js";
import { authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";
import { deriveFrontier, type ObstructionSeverity } from "../../domain/frame-core.js";

const ANY = (x: unknown) => x as any;
const READ_ROLES = ["viewer", "researcher", "admin"];

function rolesInclude(ctx: Record<string, unknown>, allowed: string[]): boolean {
  const subject = ctx["subject"] as { roles?: unknown } | undefined;
  const roles = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
  return allowed.some((r) => roles.includes(r));
}

function registerPolicies(op: string, roles: string[]): void {
  POLICIES[op] = { schemes: ["bearerAuth"], combinator: "one_of" };
  ROLE_PREDICATES[op] = (ctx) => rolesInclude(ctx, roles);
}

/** Registry entities whose table is directly problem-scoped (has a `problemId`
 *  column), excluding the Problem root. Derived, not hand-listed. */
export function problemScopedEntities(): EntityDef[] {
  return ENTITIES.filter((e) => {
    if (e.table === (problems as unknown as EntityDef["table"])) return false;
    return "problemId" in (getTableColumns(e.table) as Record<string, unknown>);
  });
}

function serializeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = v instanceof Date ? v.toISOString() : v;
  return out;
}

async function getDossier(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "GetProblemDossier");

  return withRequestTenant(req, async () => {
    const problemId = (req.params as { id: string }).id;
    const probRows = await ANY(currentDb().select().from(problems)).where(eq(problems.id, problemId)).limit(1);
    if (!probRows.length) throw Errors.notFound("Problem not found");

    // One parallel query per problem-scoped collection.
    const scoped = problemScopedEntities();
    const pairs = await Promise.all(
      scoped.map(async (e) => {
        const rows = await ANY(currentDb().select().from(e.table)).where(eq(ANY(e.table).problemId, problemId));
        return [e.resource, (rows as Array<Record<string, unknown>>).map(serializeRow)] as const;
      }),
    );
    const collections: Record<string, Array<Record<string, unknown>>> = Object.fromEntries(
      pairs.sort(([a], [b]) => a.localeCompare(b)),
    );

    // Derived frontier — computed from rows already in hand, not re-queried.
    const cons = (collections.constructions ?? []) as Array<Record<string, any>>;
    const obs = (collections.obstructions ?? []) as Array<Record<string, any>>;
    const tr = (collections.trials ?? []) as Array<Record<string, any>>;
    const frontier = deriveFrontier({
      constructions: cons.map((c) => ({ id: String(c.id), name: c.name ?? null })),
      obstructions: obs.map((o) => ({
        id: String(o.id),
        severity: o.severity as ObstructionSeverity,
        blocks: Array.isArray(o.blocks) ? o.blocks.map(String) : [],
      })),
      trials: tr.map((t) => ({
        id: String(t.id),
        outcome: String(t.outcome),
        discharges: t.discharges ?? null,
        failureModeCode:
          t.failureMode && typeof t.failureMode === "object" && "code" in t.failureMode
            ? String((t.failureMode as { code: unknown }).code)
            : null,
      })),
    });

    // Bibliography — the works this problem actually cites (evidence/citations.workId).
    const workIds = new Set<string>();
    for (const key of ["evidence", "citations"]) {
      for (const row of collections[key] ?? []) {
        if (typeof row.workId === "string") workIds.add(row.workId);
      }
    }
    const bibliography = workIds.size
      ? ((await ANY(currentDb().select().from(works)).where(inArray(works.id, [...workIds]))) as Array<Record<string, unknown>>).map(
          serializeRow,
        )
      : [];

    reply.code(200);
    return {
      problem: serializeRow(probRows[0] as Record<string, unknown>),
      collections,
      derived: { frontier, bibliography },
      meta: {
        collections: Object.keys(collections),
        counts: Object.fromEntries(Object.entries(collections).map(([k, v]) => [k, v.length])),
        generatedFrom: "entity registry: every problem-scoped table (mechanized — no hand list)",
      },
    };
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  paths["/problems/{id}/dossier"] = {
    get: {
      operationId: "GetProblemDossier",
      summary: "Complete problem read-model in one call (problem + all scoped collections + derived)",
      description:
        "Assembles a problem and every problem-scoped collection (mechanized from the "
        + "entity registry), plus the derived frontier and the cited bibliography — "
        + "eliminating a client's ~20-call fan-out when building a report or dossier.",
      tags: ["frame_core"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": {
          description: "Problem dossier",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["problem", "collections", "derived", "meta"],
                properties: {
                  problem: { type: "object", additionalProperties: true },
                  collections: { type: "object", additionalProperties: { type: "array", items: { type: "object" } } },
                  derived: {
                    type: "object",
                    properties: {
                      frontier: { type: "array", items: { type: "object" } },
                      bibliography: { type: "array", items: { type: "object" } },
                    },
                  },
                  meta: { type: "object", additionalProperties: true },
                },
              },
            },
          },
        },
        "401": { description: "unauthorized" },
        "403": { description: "forbidden" },
        "404": { description: "not_found" },
      },
    },
  };
}

export function registerDossierRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("GetProblemDossier", READ_ROLES);
  app.get("/problems/:id/dossier", getDossier);
  injectOpenApi();
}
