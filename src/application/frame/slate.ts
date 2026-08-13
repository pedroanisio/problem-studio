// GET /frame-sessions/:id/slate — the clean-slate session-start read-model
// (ADR-0007 Phase 1, FRAME-VISION "Clean-Slate Session Start").
//
// A session inherits the RECORD, not unquestioned truth: every claim of the
// session's problem is presented with its live epistemic state joined with
// THIS session's disposition, defaulting "unreviewed". Dispositions live in
// session_assessments and never touch the claim row — the orthogonality is
// structural, not conventional.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";

import { currentDb } from "../../generated/db.js";
import { claims, frameSessions, sessionAssessments } from "../../generated/db/schema.js";
import { withRequestTenant, enforceTenant } from "../../generated/middleware/tenant.js";
import { openapi } from "../../generated/openapi.js";
import { Errors } from "../errors/factories.js";
import { ANY, READ_ROLES, numericKeysOf, registerPolicies, routePreamble, serializeRow } from "../route-helpers.js";

const CLAIM_NUMERIC_KEYS = numericKeysOf(claims);

async function getSlate(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "GetFrameSessionSlate");
  const sessionId = (req.params as { id: string }).id;
  return withRequestTenant(req, async () => {
    const db = currentDb();
    const sessionRows = await ANY(db.select().from(frameSessions)).where(eq(frameSessions.id, sessionId)).limit(1);
    if (!sessionRows.length) throw Errors.notFound(`FrameSession '${sessionId}' not found`);
    const session = sessionRows[0] as Record<string, unknown>;
    // enforceTenant handles the missing-context case itself (403); the
    // assertion only narrows the type.
    enforceTenant(String(session.tenantId), req.tenant as NonNullable<typeof req.tenant>);

    const problemId = String(session.problemId);
    const claimRows = (await ANY(db.select().from(claims)).where(eq(claims.problemId, problemId))) as Array<
      Record<string, unknown>
    >;
    const assessmentRows = (await ANY(db.select().from(sessionAssessments)).where(
      eq(sessionAssessments.frameSessionId, sessionId),
    )) as Array<Record<string, unknown>>;
    const bySessionClaim = new Map(assessmentRows.map((a) => [String(a.claimId), a]));

    const slate = claimRows.map((claim) => {
      const assessment = bySessionClaim.get(String(claim.id));
      const epistemic = serializeRow(claim, CLAIM_NUMERIC_KEYS);
      return {
        claimId: String(claim.id),
        statement: epistemic["statement"],
        qualityStatus: epistemic["qualityStatus"],
        lifecycleStatus: epistemic["lifecycleStatus"],
        ...(epistemic["lifecyclePhase"] !== undefined ? { lifecyclePhase: epistemic["lifecyclePhase"] } : {}),
        ...(epistemic["supersededBy"] !== undefined ? { supersededBy: epistemic["supersededBy"] } : {}),
        ...(epistemic["confidenceScore"] !== undefined ? { confidenceScore: epistemic["confidenceScore"] } : {}),
        sessionDisposition: assessment ? String(assessment.disposition) : "unreviewed",
        ...(assessment?.rationale != null ? { dispositionRationale: String(assessment.rationale) } : {}),
        ...(assessment?.id != null ? { assessmentId: String(assessment.id) } : {}),
      };
    });

    reply.code(200);
    return { frameSessionId: sessionId, problemId, claims: slate };
  });
}

function injectOpenApi(): void {
  const paths = (openapi as { paths: Record<string, unknown> }).paths;
  const components = (openapi as { components: { schemas: Record<string, unknown> } }).components.schemas;
  components["FrameSessionSlate"] = {
    type: "object",
    required: ["frameSessionId", "problemId", "claims"],
    properties: {
      frameSessionId: { type: "string" },
      problemId: { type: "string" },
      claims: {
        type: "array",
        items: {
          type: "object",
          required: ["claimId", "qualityStatus", "lifecycleStatus", "sessionDisposition"],
          properties: {
            claimId: { type: "string" },
            statement: { type: "string" },
            qualityStatus: { type: "string" },
            lifecycleStatus: { type: "string" },
            lifecyclePhase: { type: "string" },
            supersededBy: { type: "string" },
            confidenceScore: { type: "number" },
            sessionDisposition: { type: "string", enum: ["unreviewed", "accepted", "contested"] },
            dispositionRationale: { type: "string" },
            assessmentId: { type: "string" },
          },
        },
      },
    },
  };
  paths["/frame-sessions/{id}/slate"] = {
    get: {
      operationId: "GetFrameSessionSlate",
      summary: "Clean-slate session start: the problem's claims with this session's dispositions",
      description:
        "ADR-0007 Phase 1 (FRAME-VISION). Every claim of the session's problem, with its live " +
        "epistemic state (qualityStatus, lifecycleStatus) joined with THIS session's disposition — " +
        "defaulting 'unreviewed'. Dispositions (session-assessments) are orthogonal to epistemic " +
        "state: contesting reopens investigation; only evidence moves the claim itself. " +
        "The session inherits the record, not unquestioned truth.",
      tags: ["FrameSession"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": {
          description: "The session slate",
          content: { "application/json": { schema: { $ref: "#/components/schemas/FrameSessionSlate" } } },
        },
        "404": { description: "Unknown frame session" },
      },
    },
  };
}

export function registerSlateRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("GetFrameSessionSlate", READ_ROLES);
  app.get("/frame-sessions/:id/slate", getSlate);
  injectOpenApi();
}
