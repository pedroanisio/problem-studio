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
import { claimRelationships, claims, evidence, frameSessions, justificationSets, sessionAssessments } from "../../generated/db/schema.js";
import { withRequestTenant, enforceTenant } from "../../generated/middleware/tenant.js";
import { openapi } from "../../generated/openapi.js";
import { Errors } from "../errors/factories.js";
import { deriveClaimStrengths } from "../../domain/claim-strength.js";
import { millis } from "../../domain/time.js";
import { ANY, READ_ROLES, numericKeysOf, registerPolicies, routePreamble, serializeRow } from "../route-helpers.js";

const CLAIM_NUMERIC_KEYS = numericKeysOf(claims);

async function getSlate(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "GetFrameSessionSlate");
  const sessionId = (req.params as { id: string }).id;
  return withRequestTenant(req, async () => {
    const db = currentDb();
    const sessionRows = await ANY(db.select().from(frameSessions)).where(eq(frameSessions.id, sessionId)).limit(1);
    if (!sessionRows.length) throw Errors.notFound({ resource: "FrameSession", id: sessionId });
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
    const relationshipRows = (await ANY(db.select().from(claimRelationships)).where(
      eq(claimRelationships.problemId, problemId),
    )) as Array<Record<string, unknown>>;
    const setRows = (await ANY(db.select().from(justificationSets)).where(
      eq(justificationSets.problemId, problemId),
    )) as Array<Record<string, unknown>>;
    const evidenceRows = (await ANY(db.select().from(evidence)).where(
      eq(evidence.problemId, problemId),
    )) as Array<Record<string, unknown>>;
    // ADR-0012 strength propagation: min through a set, max across sets.
    const strengths = deriveClaimStrengths({
      claims: claimRows.map((c) => ({ id: String(c.id) })),
      relationships: relationshipRows.map((r) => ({
        fromClaimId: String(r.fromClaimId),
        toClaimId: String(r.toClaimId),
        type: String(r.type),
      })),
      justificationSets: setRows.map((j) => ({
        id: String(j.id),
        claimId: String(j.claimId),
        members: (Array.isArray(j.members) ? j.members : []).map(String),
      })),
      evidence: evidenceRows.map((e) => ({
        claimId: String(e.claimId),
        strength: e.strength == null ? null : String(e.strength),
        lifecycle: e.lifecycle == null ? null : String(e.lifecycle),
        supports: e.supports === true,
      })),
    });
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
        ...(strengths.has(String(claim.id)) ? { strengthNow: strengths.get(String(claim.id)) } : {}),
        sessionDisposition: assessment ? String(assessment.disposition) : "unreviewed",
        ...(assessment?.rationale != null ? { dispositionRationale: String(assessment.rationale) } : {}),
        ...(assessment?.id != null ? { assessmentId: String(assessment.id) } : {}),
      };
    });

    // ADR-0013 bounded review: the queue a session MUST look at — critical ∪
    // dirty ∪ quarantined. Everything else loads unreviewed and is gated on use.
    //
    // ADR-0022 (S5): the DIRTY term is now session-relative. A claim is dirty
    // FOR THIS SESSION when it changed after this session last revalidated;
    // the watermark falls back to `startedAt`, so a fresh session's queue is
    // the changes made since it opened. `critical` and `quarantined` stay
    // unconditional — they are properties of the claim, not of who is looking.
    //
    // Previously this read the problem-wide `dirty` flag, which any session's
    // sweep could clear for everyone.
    const watermark = millis(session.revalidatedAt ?? session.startedAt);
    // `>=`, not `>`: the sweep places its watermark one millisecond PAST the
    // newest change it revalidated, so everything it covered is strictly below
    // this line and anything later is at or above it.
    const dirtyForThisSession = (claim: Record<string, unknown>): boolean => {
      if (claim.dirtiedAt == null) return false;
      return millis(claim.dirtiedAt) >= watermark;
    };
    const reviewQueue = claimRows
      .filter((c) => c.critical === true || c.quarantined === true || dirtyForThisSession(c))
      .map((c) => String(c.id))
      .sort();

    reply.code(200);
    return { frameSessionId: sessionId, problemId, claims: slate, reviewQueue };
  });
}

function injectOpenApi(): void {
  const paths = (openapi as { paths: Record<string, unknown> }).paths;
  const components = (openapi as { components: { schemas: Record<string, unknown> } }).components.schemas;
  components["FrameSessionSlate"] = {
    type: "object",
    required: ["frameSessionId", "problemId", "claims", "reviewQueue"],
    properties: {
      frameSessionId: { type: "string" },
      problemId: { type: "string" },
      reviewQueue: {
        type: "array",
        items: { type: "string" },
        description: "ADR-0013 bounded review: claim ids this session must review — critical ∪ dirty-since-last-sweep.",
      },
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
            strengthNow: {
              type: "string",
              enum: ["witnessed", "checked", "measured", "cited"],
              description: "ADR-0012 derived strength: min through a justification set, max across sets.",
            },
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
