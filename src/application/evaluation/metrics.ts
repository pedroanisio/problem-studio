// HUMAN-OWNED (src/application extension zone).
// FRAME §8 backend success metrics endpoint.
//
//   GET /problems/:id/metrics → data-backed §8 metrics for the problem.
//
// Thin I/O wrapper over the pure computeProblemMetrics. PALS's LAW: a function
// of stored rows; non-derivable metrics come back null+note, never faked.

import { and, eq, inArray } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { currentDb } from "../../generated/db.js";
import { Errors } from "../errors/factories.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";
import { claims, deduplicationResults, evidence, facts, limitations, problems } from "../../generated/db/schema.js";
import { computeProblemMetrics } from "../../domain/problem-metrics.js";

const ANY = (x: unknown) => x as any;
const READ_ROLES = ["viewer", "researcher", "admin"];

async function getMetrics(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "GetProblemMetrics");

  return withRequestTenant(req, async () => {
    const problemId = (req.params as { problemId: string }).problemId;
    const prob = await ANY(currentDb().select().from(problems)).where(eq(problems.id, problemId)).limit(1);
    if (!prob.length) throw Errors.notFound({ resource: "Problem", id: problemId, path: "/problemId" });

    const [claimRows, factRows, evidenceRows, limitationRows] = await Promise.all([
      ANY(currentDb().select({ id: claims.id, kind: claims.kind }).from(claims)).where(eq(claims.problemId, problemId)),
      ANY(currentDb().select({ id: facts.id }).from(facts)).where(eq(facts.problemId, problemId)),
      ANY(currentDb().select({ id: evidence.id }).from(evidence)).where(eq(evidence.problemId, problemId)),
      ANY(currentDb().select({ hypothesisId: limitations.hypothesisId }).from(limitations)).where(eq(limitations.problemId, problemId)),
    ]);

    // entity_equivalence verdicts scoped to this problem's claims/facts.
    const sourceIds = [
      ...(claimRows as Array<{ id: string }>).map((c) => c.id),
      ...(factRows as Array<{ id: string }>).map((f) => f.id),
    ];
    const dedupVerdicts = sourceIds.length
      ? await ANY(currentDb().select({ reviewOutcome: deduplicationResults.reviewOutcome }).from(deduplicationResults)).where(
          and(eq(deduplicationResults.matchType, "entity_equivalence"), inArray(deduplicationResults.sourceId, sourceIds)),
        )
      : [];

    const metrics = computeProblemMetrics({
      claims: claimRows,
      factCount: factRows.length,
      evidenceCount: evidenceRows.length,
      limitations: limitationRows,
      dedupVerdicts,
    });

    reply.code(200);
    return { problemId, ...metrics };
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const problem = { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } };
  paths["/problems/{problemId}/metrics"] = {
    get: {
      operationId: "GetProblemMetrics",
      summary: "Data-backed §8 success metrics for a problem (dedup accuracy, research quality)",
      tags: ["evaluation"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": { description: "Metrics", content: { "application/json": { schema: { type: "object", additionalProperties: true } } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "404": { description: "not_found", content: problem },
      },
    },
  };
}

/** Register the §8 metrics route + RBAC. */
export function registerMetricsRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  POLICIES["GetProblemMetrics"] = { schemes: [...APPLICATION_AUTH_SCHEMES], combinator: "one_of" };
  ROLE_PREDICATES["GetProblemMetrics"] = (ctx) => {
    const subject = ctx["subject"] as { roles?: unknown } | undefined;
    const r = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
    return READ_ROLES.some((x) => r.includes(x));
  };
  app.get("/problems/:problemId/metrics", getMetrics);
  injectOpenApi();
}
