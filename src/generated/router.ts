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
//     `claim_audit_log`. See docs/history/frame-core-reconciliation.md.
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
import { defaultRemediation, ERROR_REGISTRY, isErrorClass } from "./errors.js";
import { Errors } from "../application/errors/factories.js";

// D1 (BEST_PRACTICES_ALIGNMENT.md): every problem envelope's `type` is the
// path-absolute reference "/errors/<class>" (see problemTypeUri in errors.ts).
// This endpoint is what those references dereference to: the registry row as
// public reference data, same public-read posture as GET /frame/vocabulary.
async function handleGetErrorClass(req: { params: unknown }) {
  const { error_class } = req.params as { error_class: string };
  if (!isErrorClass(error_class)) throw Errors.notFound({ resource: "ErrorClass", id: error_class, path: "/error_class" });
  const row = ERROR_REGISTRY[error_class];
  return {
    errorClass: error_class,
    code: row.code,
    status: row.status,
    retryable: row.retryable,
    remediation: defaultRemediation(error_class),
    law: row.law,
  };
}

function injectErrorCatalogOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  paths["/errors/{error_class}"] = {
    get: {
      operationId: "GetErrorClass",
      summary: "Dereference a problem envelope's `type` reference (ADR-0001 error registry row)",
      description:
        "Every RFC 9457 envelope this API emits carries `type: \"/errors/<class>\"`. "
        + "Resolving that reference lands here: the ER:* registry row (status, "
        + "retryability, default remediation, governing law) as public reference data.",
      tags: ["reference"],
      parameters: [
        { name: "error_class", in: "path", required: true, schema: { type: "string" } },
      ],
      responses: {
        "200": {
          description: "Error registry row",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["errorClass", "code", "status", "retryable", "remediation"],
                properties: {
                  errorClass: { type: "string" },
                  code: { type: "string", description: "Machine-stable ER:* code" },
                  status: { type: "integer" },
                  retryable: { type: "boolean" },
                  remediation: { type: "object", additionalProperties: true },
                  law: { type: ["string", "null"] },
                },
              },
            },
          },
        },
        "404": {
          description: "not_found",
          content: {
            "application/problem+json": {
              schema: { $ref: "#/components/schemas/ProblemDetails" },
            },
          },
        },
      },
    },
  };
}

export function registerRoutes(app: FastifyInstance<any, any, any, any, any>) {
  app.get("/openapi.json", async () => openapi);
  // ADR-0001 error registry as a resolvable reference surface (D1).
  injectErrorCatalogOpenApi();
  app.get("/errors/:error_class", handleGetErrorClass);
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
