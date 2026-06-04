// SPECFORGE:GENERATED
// Source: interface.operation_bindings
// Spec path: /interface/operation_bindings
// HTTP route registration


import type { FastifyInstance } from "fastify";
import { handleCreateProblem } from "./handlers/commands/CreateProblem.js";
import { handleCreateStudio } from "./handlers/commands/CreateStudio.js";
import { handleCommitSession } from "./handlers/commands/CommitSession.js";
import { handleProposeClaim } from "./handlers/commands/ProposeClaim.js";
import { handleSubmitClaimForVerification } from "./handlers/commands/SubmitClaimForVerification.js";
import { handleVerifyClaim } from "./handlers/commands/VerifyClaim.js";
import { handleContestClaim } from "./handlers/commands/ContestClaim.js";
import { handleRefuteClaim } from "./handlers/commands/RefuteClaim.js";
import { handleSupersedeClaim } from "./handlers/commands/SupersedeClaim.js";
import { handleRetractClaim } from "./handlers/commands/RetractClaim.js";
import { handleAskQuestion } from "./handlers/commands/AskQuestion.js";
import { handleResolveQuestion } from "./handlers/commands/ResolveQuestion.js";
import { handleGetProblem } from "./handlers/queries/GetProblem.js";
import { handleGetClaim } from "./handlers/queries/GetClaim.js";
import { handleListClaimsForProblem } from "./handlers/queries/ListClaimsForProblem.js";
import { handleListStudiosForProblem } from "./handlers/queries/ListStudiosForProblem.js";
// Spec-extension handlers: Fact & Source HTTP surface.
import { handleCreateFact } from "./handlers/commands/CreateFact.js";
import { handleGetFact } from "./handlers/queries/GetFact.js";
import { handleListFactsForProblem } from "./handlers/queries/ListFactsForProblem.js";
import { handleCreateSource } from "./handlers/commands/CreateSource.js";
import { handleGetSource } from "./handlers/queries/GetSource.js";
import { handleListSourcesForProblem } from "./handlers/queries/ListSourcesForProblem.js";
import { openapi } from "./openapi.js";

export function registerRoutes(app: FastifyInstance<any, any, any, any, any>) {
  app.get("/openapi.json", async () => openapi);
  app.post("/problems", handleCreateProblem);
  app.post("/studios", handleCreateStudio);
  app.post("/studios/:id/sessions", handleCommitSession);
  app.post("/claims", handleProposeClaim);
  app.post("/claims/:id/submit", handleSubmitClaimForVerification);
  app.post("/claims/:id/verify", handleVerifyClaim);
  app.post("/claims/:id/contest", handleContestClaim);
  app.post("/claims/:id/refute", handleRefuteClaim);
  app.post("/claims/:id/supersede", handleSupersedeClaim);
  app.post("/claims/:id/retract", handleRetractClaim);
  app.post("/questions", handleAskQuestion);
  app.post("/questions/:id/resolve", handleResolveQuestion);
  app.get("/problems/:id", handleGetProblem);
  app.get("/claims/:id", handleGetClaim);
  app.get("/problems/:problemId/claims", handleListClaimsForProblem);
  app.get("/problems/:problemId/studios", handleListStudiosForProblem);
  // Spec-extension routes: Fact & Source.
  app.post("/facts", handleCreateFact);
  app.get("/facts/:id", handleGetFact);
  app.get("/problems/:problemId/facts", handleListFactsForProblem);
  app.post("/sources", handleCreateSource);
  app.get("/sources/:id", handleGetSource);
  app.get("/problems/:problemId/sources", handleListSourcesForProblem);
}

/** Non-HTTP bindings declared in the spec. Materialized by the kafka / subscription consumers under the event_driven profile; unmaterialized under mvp / production. */
export const NON_HTTP_BINDINGS = [] as const;
