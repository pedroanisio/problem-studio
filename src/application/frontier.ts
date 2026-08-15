import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";

import { currentDb } from "../generated/db.js";
import { constructions, directions, obstructions, problems, trials } from "../generated/db/schema.js";
import { Errors } from "./errors/factories.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../generated/middleware/auth.js";
import { rateLimit } from "../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../generated/middleware/tenant.js";
import { authorize } from "../generated/middleware/rbac.js";
import { registerPolicies } from "./route-helpers.js";
import { openapi } from "../generated/openapi.js";
import {
  deriveDirectionFrontier,
  deriveFrontier,
  FRONTIER_STATUSES,
  type FrontierStatus,
  type ObstructionSeverity,
} from "../domain/frame-core.js";

const ANY = (x: unknown) => x as any;
const READ_ROLES = ["viewer", "researcher", "admin"];


async function getFrontier(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "GetProblemFrontier");

  return withRequestTenant(req, async () => {
    const problemId = (req.params as { id: string }).id;
    const found = await ANY(currentDb().select({ id: problems.id }).from(problems)).where(eq(problems.id, problemId)).limit(1);
    if (!found.length) throw Errors.notFound({ resource: "Problem", id: problemId });

    const constructionRows = await ANY(
      currentDb().select({ id: constructions.id, name: constructions.name }).from(constructions),
    ).where(eq(constructions.problemId, problemId));
    const obstructionRows = await ANY(
      currentDb().select({ id: obstructions.id, severity: obstructions.severity, blocks: obstructions.blocks, defeats: obstructions.defeats }).from(obstructions),
    ).where(eq(obstructions.problemId, problemId));
    const trialRows = await ANY(
      currentDb()
        .select({ id: trials.id, outcome: trials.outcome, discharges: trials.discharges, failureMode: trials.failureMode })
        .from(trials),
    ).where(eq(trials.problemId, problemId));
    // ADR-0030: a trial names a direction, so the directions must be loaded for
    // its outcome to reach the construction the direction attacks.
    const directionRows = await ANY(
      currentDb()
        .select({
          directionId: directions.directionId,
          constructionId: directions.constructionId,
          status: directions.status,
          label: directions.label,
        })
        .from(directions),
    ).where(eq(directions.problemId, problemId));

    const trialInput = (trialRows as Array<{ id: string; outcome: string; discharges: string | null; failureMode: unknown }>).map(
      (row) => ({
        id: row.id,
        outcome: row.outcome,
        discharges: row.discharges,
        failureModeCode:
          row.failureMode && typeof row.failureMode === "object" && "code" in row.failureMode
            ? String((row.failureMode as { code: unknown }).code)
            : null,
      }),
    );

    const frontier = deriveFrontier({
      constructions: constructionRows as Array<{ id: string; name: string | null }>,
      directions: directionRows as Array<{ directionId: string; constructionId: string | null }>,
      obstructions: (obstructionRows as Array<{ id: string; severity: ObstructionSeverity; blocks: unknown; defeats?: unknown }>).map((row) => ({
        id: row.id,
        severity: row.severity,
        blocks: Array.isArray(row.blocks) ? row.blocks.map(String) : [],
        defeats: Array.isArray(row.defeats) ? row.defeats.map(String) : [],
      })),
      trials: trialInput,
    });

    // ADR-0030: the direction frontier is DERIVED here, and the authored
    // `directions.status` column is reported beside it as `storedStatus`. When
    // they agree that is evidence the record is sound; when they diverge, the
    // divergence is the finding — so it is named, not silently resolved.
    const directionFrontier = deriveDirectionFrontier({
      directions: directionRows as Array<{ directionId: string; status: FrontierStatus; label: string }>,
      trials: trialInput,
    });

    reply.code(200);
    return { problemId, frontier, directionFrontier };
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
                required: ["problemId", "frontier", "directionFrontier"],
                properties: {
                  problemId: { type: "string" },
                  frontier: {
                    type: "array",
                    description:
                      "Construction frontier, derived from obstructions and from the trials that discharged each construction's direction.",
                    items: {
                      type: "object",
                      required: ["strategy", "status", "basis", "priority", "note"],
                      properties: {
                        strategy: { type: "string" },
                        // Derived from frame-core, never transcribed: a
                        // hand-copied value set is exactly how FR:SOL could
                        // have shipped in the domain and not in the contract.
                        status: { enum: [...FRONTIER_STATUSES] },
                        basis: { type: "array", items: { type: "string" } },
                        priority: { type: ["integer", "null"] },
                        note: { type: "string" },
                      },
                    },
                  },
                  directionFrontier: {
                    type: "array",
                    description:
                      "Direction frontier, derived from executed trials. `status` is authoritative; `storedStatus` echoes the authored directions.status column and `drift` is true where they disagree.",
                    items: {
                      type: "object",
                      required: ["directionId", "status", "storedStatus", "drift", "basis", "label"],
                      properties: {
                        directionId: { type: "string" },
                        status: { enum: [...FRONTIER_STATUSES] },
                        storedStatus: { enum: [...FRONTIER_STATUSES] },
                        drift: { type: "boolean" },
                        basis: { type: "array", items: { type: "string" } },
                        label: { type: "string" },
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
