import Fastify from "fastify";
import { describe, expect, it } from "vitest";

import { registerReasoningRoutes } from "../../src/application/reasoning/routes.js";
import { openapi } from "../../src/generated/openapi.js";
import { POLICIES, ROLE_PREDICATES } from "../../src/generated/middleware/rbac.js";

async function collectRoutes(): Promise<Set<string>> {
  const routes = new Set<string>();
  const app = Fastify();
  app.addHook("onRoute", (r) => routes.add(`${r.method} ${r.url}`));
  registerReasoningRoutes(app);
  await app.ready();
  await app.close();
  return routes;
}

describe("Phase 2 reasoning route registration", () => {
  it("registers extraction, inference, and resolution routes", async () => {
    const routes = await collectRoutes();
    expect(routes.has("POST /problems/:problemId/reasoning/extract")).toBe(true);
    expect(routes.has("POST /canonical-triple-candidates/:id/resolve")).toBe(true);
    expect(routes.has("POST /problems/:problemId/reasoning/infer")).toBe(true);
    expect(routes.has("POST /reasoning-inferences/:id/resolve")).toBe(true);
  });

  it("gates every reasoning operation with RBAC policies", () => {
    registerReasoningRoutes(Fastify());
    for (const op of [
      "ExtractCanonicalTriples",
      "ResolveCanonicalTripleCandidate",
      "RunReasoningInference",
      "ResolveReasoningInference",
    ]) {
      expect(POLICIES[op], op).toBeDefined();
      expect(ROLE_PREDICATES[op], op).toBeTypeOf("function");
      expect(ROLE_PREDICATES[op]({ subject: { roles: ["viewer"] } }), op).toBe(false);
      expect(ROLE_PREDICATES[op]({ subject: { roles: ["researcher"] } }), op).toBe(true);
    }
  });

  it("injects the reasoning paths into OpenAPI", () => {
    registerReasoningRoutes(Fastify());
    const paths = openapi.paths as Record<string, unknown>;
    expect(paths["/problems/{problemId}/reasoning/extract"]).toBeDefined();
    expect(paths["/canonical-triple-candidates/{id}/resolve"]).toBeDefined();
    expect(paths["/problems/{problemId}/reasoning/infer"]).toBeDefined();
    expect(paths["/reasoning-inferences/{id}/resolve"]).toBeDefined();
  });

  it("documents concrete request and response schemas for reasoning endpoints", () => {
    registerReasoningRoutes(Fastify());
    const paths = openapi.paths as Record<string, any>;

    const extractSchema =
      paths["/problems/{problemId}/reasoning/extract"].post.requestBody.content["application/json"].schema;
    expect(extractSchema).toMatchObject({
      type: "object",
      required: ["statement"],
      additionalProperties: false,
      properties: {
        statement: { type: "string", minLength: 1 },
        allowDeterministicFallback: { type: "boolean" },
      },
    });

    const extractResponse =
      paths["/problems/{problemId}/reasoning/extract"].post.responses["201"].content["application/json"].schema;
    expect(extractResponse.properties.items.items.required).toContain("extractionMethod");
    expect(extractResponse.properties.items.items.additionalProperties).toBe(false);

    const resolveSchema =
      paths["/canonical-triple-candidates/{id}/resolve"].post.requestBody.content["application/json"].schema;
    expect(resolveSchema).toMatchObject({
      type: "object",
      required: ["outcome", "reviewedByAgentId"],
      additionalProperties: false,
    });

    const inferSchema =
      paths["/problems/{problemId}/reasoning/infer"].post.requestBody.content["application/json"].schema;
    expect(inferSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      properties: { allowLocalFallback: { type: "boolean" } },
    });

    const inferenceResponse =
      paths["/problems/{problemId}/reasoning/infer"].post.responses["201"].content["application/json"].schema;
    expect(inferenceResponse.properties.items.items.required).toContain("supportingAxiomIds");
  });
});
