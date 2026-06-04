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
});
