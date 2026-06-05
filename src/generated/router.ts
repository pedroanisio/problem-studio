// HTTP route registration


import type { FastifyInstance } from "fastify";
// NOTE (frame_core reconciliation, 2026-06-04):
//   • Plain create/get for problems/claims/facts are owned by the uniform
//     frame_core CRUD layer (src/application/crud) — real persistence.
//   • The spec claim-lifecycle transition commands (submit/verify/contest/
//     refute/supersede/retract) were REMOVED: their state vocabulary
//     (proposed/under_verification/verified/contested/retracted) and the
//     claim.verifications column do not exist under frame_core. Claim state is
//     now the `claim_lifecycle_status` column (asserted/assumed/proven/refuted/
//     superseded), changed via PATCH /claims/:id, with history in
//     `claim_audit_log`. See docs/frame-core-reconciliation.md.
//   • Studio/session/question/source workflow endpoints are KEPT ALONGSIDE.
import { handleCreateStudio } from "./handlers/commands/CreateStudio.js";
import { handleCommitSession } from "./handlers/commands/CommitSession.js";
import { handleAskQuestion } from "./handlers/commands/AskQuestion.js";
import { handleResolveQuestion } from "./handlers/commands/ResolveQuestion.js";
import { handleListClaimsForProblem } from "./handlers/queries/ListClaimsForProblem.js";
import { handleListStudiosForProblem } from "./handlers/queries/ListStudiosForProblem.js";
// Spec-extension handlers: Fact & Source list surface (create/get moved to CRUD).
import { handleListFactsForProblem } from "./handlers/queries/ListFactsForProblem.js";
import { handleCreateSource } from "./handlers/commands/CreateSource.js";
import { handleGetSource } from "./handlers/queries/GetSource.js";
import { handleListSourcesForProblem } from "./handlers/queries/ListSourcesForProblem.js";
import { openapi } from "./openapi.js";

export function registerRoutes(app: FastifyInstance<any, any, any, any, any>) {
  app.get("/openapi.json", async () => openapi);
  // Studio / session workflow (kept alongside).
  app.post("/studios", handleCreateStudio);
  app.post("/studios/:id/sessions", handleCommitSession);
  // Question workflow (kept alongside).
  app.post("/questions", handleAskQuestion);
  app.post("/questions/:id/resolve", handleResolveQuestion);
  // Nested list queries (kept alongside; distinct paths from CRUD list).
  app.get("/problems/:problemId/claims", handleListClaimsForProblem);
  app.get("/problems/:problemId/studios", handleListStudiosForProblem);
  app.get("/problems/:problemId/facts", handleListFactsForProblem);
  // Source workflow (kept alongside; frame_core normalizes sources into
  // works/quotations/citations, but the operator chose to keep these).
  app.post("/sources", handleCreateSource);
  app.get("/sources/:id", handleGetSource);
  app.get("/problems/:problemId/sources", handleListSourcesForProblem);
}

/** Non-HTTP bindings declared in the spec. Materialized by the kafka / subscription consumers under the event_driven profile; unmaterialized under mvp / production. */
export const NON_HTTP_BINDINGS = [] as const;
