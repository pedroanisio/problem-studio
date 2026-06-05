import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";

import { currentDb } from "../generated/db.js";
import { constructions, obstructions, problems, trials } from "../generated/db/schema.js";
import { Errors } from "./errors/factories.js";
import { authenticate } from "../generated/middleware/auth.js";
import { rateLimit } from "../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../generated/middleware/rbac.js";
import { openapi } from "../generated/openapi.js";
import { deriveFrontier, type ObstructionSeverity } from "../domain/frame-core.js";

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

async function getFrontier(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "GetProblemFrontier");

  return withRequestTenant(req, async () => {
    const problemId = (req.params as { id: string }).id;
    const found = await ANY(currentDb().select({ id: problems.id }).from(problems)).where(eq(problems.id, problemId)).limit(1);
    if (!found.length) throw Errors.notFound("Problem not found");

    const constructionRows = await ANY(
      currentDb().select({ id: constructions.id, name: constructions.name }).from(constructions),
    ).where(eq(constructions.problemId, problemId));
    const obstructionRows = await ANY(
      currentDb().select({ id: obstructions.id, severity: obstructions.severity, blocks: obstructions.blocks }).from(obstructions),
    ).where(eq(obstructions.problemId, problemId));
    const trialRows = await ANY(
      currentDb()
        .select({ id: trials.id, outcome: trials.outcome, discharges: trials.discharges, failureMode: trials.failureMode })
        .from(trials),
    ).where(eq(trials.problemId, problemId));

    const frontier = deriveFrontier({
      constructions: constructionRows as Array<{ id: string; name: string | null }>,
      obstructions: (obstructionRows as Array<{ id: string; severity: ObstructionSeverity; blocks: unknown }>).map((row) => ({
        id: row.id,
        severity: row.severity,
        blocks: Array.isArray(row.blocks) ? row.blocks.map(String) : [],
      })),
      trials: (trialRows as Array<{ id: string; outcome: string; discharges: string | null; failureMode: unknown }>).map((row) => ({
        id: row.id,
        outcome: row.outcome,
        discharges: row.discharges,
        failureModeCode:
          row.failureMode && typeof row.failureMode === "object" && "code" in row.failureMode
            ? String((row.failureMode as { code: unknown }).code)
            : null,
      })),
    });

    reply.code(200);
    return { problemId, frontier };
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, any>;
  paths["/problems/{id}/frontier"] = {
    get: {
      operationId: "GetProblemFrontier",
      summary: "Get derived FRAME frontier for a problem",
      tags: ["frame_core"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": {
          description: "Derived frontier",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["problemId", "frontier"],
                properties: {
                  problemId: { type: "string" },
                  frontier: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["strategy", "status", "basis", "priority", "note"],
                      properties: {
                        strategy: { type: "string" },
                        status: { enum: ["FR:UNT", "FR:VIA", "FR:PRM", "FR:DED", "FR:BLK", "FR:RTY"] },
                        basis: { type: "array", items: { type: "string" } },
                        priority: { type: ["integer", "null"] },
                        note: { type: "string" },
                      },
                    },
                  },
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

export function registerFrontierRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("GetProblemFrontier", READ_ROLES);
  app.get("/problems/:id/frontier", getFrontier);
  injectOpenApi();
}
