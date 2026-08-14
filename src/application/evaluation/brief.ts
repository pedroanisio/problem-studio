// HUMAN-OWNED (src/application extension zone).
// FRAME Phase 3 (Evaluate) — "Next Researcher" brief endpoint.
//
//   GET /problems/:id/brief → per-hypothesis proved/disproved/open summary +
//                             child hypotheses + limitations + generativeness.
//
// Thin I/O wrapper over the pure projection (src/domain/next-researcher-brief.ts).
// PALS's LAW: a deterministic projection of stored rows — no model calls, no
// generated prose.

import { and, eq, inArray, or } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { currentDb } from "../../generated/db.js";
import { Errors } from "../errors/factories.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";
import {
  citations,
  claimRelationships,
  claims,
  disputes,
  findings,
  limitations,
  problems,
  sessionAssessments,
} from "../../generated/db/schema.js";
import { buildProblemBrief } from "../../domain/next-researcher-brief.js";

const ANY = (x: unknown) => x as any;
const READ_ROLES = ["viewer", "researcher", "admin"];

async function getBrief(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "GetProblemBrief");

  return withRequestTenant(req, async () => {
    const problemId = (req.params as { problemId: string }).problemId;
    const prob = await ANY(currentDb().select().from(problems)).where(eq(problems.id, problemId)).limit(1);
    if (!prob.length) throw Errors.notFound({ resource: "Problem", id: problemId, path: "/problemId" });

    // Claims first — their ids scope the disputes query (disputes has no problemId).
    const claimRows = await ANY(
      currentDb().select({ id: claims.id, kind: claims.kind, lifecycleStatus: claims.lifecycleStatus, statement: claims.statement }).from(claims),
    ).where(eq(claims.problemId, problemId));
    const claimIds = (claimRows as Array<{ id: string }>).map((c) => c.id);

    const [relRows, findingRows, citationRows, disputeRows, limitationRows] = await Promise.all([
      ANY(currentDb().select({ fromClaimId: claimRelationships.fromClaimId, toClaimId: claimRelationships.toClaimId, type: claimRelationships.type }).from(claimRelationships)).where(eq(claimRelationships.problemId, problemId)),
      ANY(currentDb().select({ testsHypothesisId: findings.testsHypothesisId, outcome: findings.outcome }).from(findings)).where(eq(findings.problemId, problemId)),
      ANY(currentDb().select({ citingClaimId: citations.citingClaimId, kind: citations.kind }).from(citations)).where(eq(citations.problemId, problemId)),
      claimIds.length
        ? ANY(currentDb().select({ claimId1: disputes.claimId1, claimId2: disputes.claimId2, outcome: disputes.outcome }).from(disputes)).where(
            or(inArray(disputes.claimId1, claimIds), inArray(disputes.claimId2, claimIds)),
          )
        : Promise.resolve([]),
      ANY(currentDb().select({ id: limitations.id, hypothesisId: limitations.hypothesisId, statement: limitations.statement, scope: limitations.scope }).from(limitations)).where(eq(limitations.problemId, problemId)),
    ]);

    const contestedRows = claimIds.length
      ? await ANY(
          currentDb()
            .select({
              claimId: sessionAssessments.claimId,
              frameSessionId: sessionAssessments.frameSessionId,
              rationale: sessionAssessments.rationale,
            })
            .from(sessionAssessments),
        ).where(and(eq(sessionAssessments.disposition, "contested"), inArray(sessionAssessments.claimId, claimIds)))
      : [];

    const brief = buildProblemBrief({
      problemId,
      claims: claimRows,
      relationships: relRows,
      findings: findingRows,
      citations: citationRows,
      disputes: disputeRows,
      limitations: limitationRows,
      contestedAssessments: contestedRows,
    });

    reply.code(200);
    return brief;
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const problem = { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } };
  paths["/problems/{problemId}/brief"] = {
    get: {
      operationId: "GetProblemBrief",
      summary: "Next Researcher brief: proved/disproved/open per hypothesis (FRAME Phase 3)",
      tags: ["evaluation"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": { description: "Problem brief", content: { "application/json": { schema: { type: "object", additionalProperties: true } } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "404": { description: "not_found", content: problem },
      },
    },
  };
}

/** Register the Next Researcher brief route + RBAC. */
export function registerBriefRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  POLICIES["GetProblemBrief"] = { schemes: [...APPLICATION_AUTH_SCHEMES], combinator: "one_of" };
  ROLE_PREDICATES["GetProblemBrief"] = (ctx) => {
    const subject = ctx["subject"] as { roles?: unknown } | undefined;
    const r = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
    return READ_ROLES.some((x) => r.includes(x));
  };
  app.get("/problems/:problemId/brief", getBrief);
  injectOpenApi();
}
