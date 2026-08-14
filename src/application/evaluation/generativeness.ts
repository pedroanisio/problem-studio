// HUMAN-OWNED (src/application extension zone).
// FRAME Phase 3 (Evaluate) — generativeness scorecard endpoint.
//
//   GET /problems/:id/generativeness → per-hypothesis generativeness scores
//
// Thin I/O wrapper: it fetches the problem's claims, claim→claim relationships,
// findings, and citations, and hands them to the pure scorer
// (src/domain/generativeness.ts). PALS's LAW: the score is a deterministic
// function of stored rows — no model calls, no inference. Sub-scores that are
// not measurable for a hypothesis come back `null` with a note, never faked.

import { eq } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { currentDb } from "../../generated/db.js";
import { Errors } from "../errors/factories.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";
import { citations, claimRelationships, claims, findings, problems } from "../../generated/db/schema.js";
import { scoreGenerativeness } from "../../domain/generativeness.js";

const ANY = (x: unknown) => x as any;
const READ_ROLES = ["viewer", "researcher", "admin"];

async function getGenerativeness(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "GetProblemGenerativeness");

  return withRequestTenant(req, async () => {
    const problemId = (req.params as { problemId: string }).problemId;
    const prob = await ANY(currentDb().select().from(problems)).where(eq(problems.id, problemId)).limit(1);
    if (!prob.length) throw Errors.notFound({ resource: "Problem", id: problemId, path: "/problemId" });

    const [claimRows, relRows, findingRows, citationRows] = await Promise.all([
      ANY(currentDb().select({ id: claims.id, kind: claims.kind, lifecycleStatus: claims.lifecycleStatus }).from(claims)).where(eq(claims.problemId, problemId)),
      ANY(currentDb().select({ fromClaimId: claimRelationships.fromClaimId, toClaimId: claimRelationships.toClaimId, type: claimRelationships.type }).from(claimRelationships)).where(eq(claimRelationships.problemId, problemId)),
      ANY(currentDb().select({ testsHypothesisId: findings.testsHypothesisId, outcome: findings.outcome }).from(findings)).where(eq(findings.problemId, problemId)),
      ANY(currentDb().select({ citingClaimId: citations.citingClaimId, kind: citations.kind }).from(citations)).where(eq(citations.problemId, problemId)),
    ]);

    const hypotheses = scoreGenerativeness({
      claims: claimRows,
      relationships: relRows,
      findings: findingRows,
      citations: citationRows,
    });

    reply.code(200);
    return { problemId, count: hypotheses.length, hypotheses };
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const problem = { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } };
  paths["/problems/{problemId}/generativeness"] = {
    get: {
      operationId: "GetProblemGenerativeness",
      summary: "Per-hypothesis generativeness scorecard for a problem (FRAME Phase 3)",
      tags: ["evaluation"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": {
          description: "Generativeness scorecards",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  problemId: { type: "string" },
                  count: { type: "integer" },
                  hypotheses: { type: "array", items: { type: "object", additionalProperties: true } },
                },
                required: ["problemId", "count", "hypotheses"],
              },
            },
          },
        },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "404": { description: "not_found", content: problem },
      },
    },
  };
}

/** Register the generativeness scorecard route + RBAC. */
export function registerEvaluationRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  POLICIES["GetProblemGenerativeness"] = { schemes: [...APPLICATION_AUTH_SCHEMES], combinator: "one_of" };
  ROLE_PREDICATES["GetProblemGenerativeness"] = (ctx) => {
    const subject = ctx["subject"] as { roles?: unknown } | undefined;
    const r = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
    return READ_ROLES.some((x) => r.includes(x));
  };
  app.get("/problems/:problemId/generativeness", getGenerativeness);
  injectOpenApi();
}
