// GET /problems/:id/dossier assembles the whole problem read-model in one call.
// Tests cover: it returns the problem + scoped collections + derived frontier in
// a single request; the collection set is mechanized (derived from the registry,
// so it covers the problem-scoped entities); auth is enforced; unknown id 404s.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
// NB: problemScopedEntities is imported dynamically inside the test (not at the
// top) — a static import would load middleware/auth.ts before the harness sets
// JWKS_URI, breaking JWT verification (the auth env is read at module load).

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  return { app, jwt };
}

async function post(app: any, jwt: string, url: string, payload: Record<string, unknown>) {
  const res = await app.inject({ method: "POST", url, headers: auth(jwt), payload });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe("GET /problems/:id/dossier", () => {
  it("assembles the problem + scoped collections + derived frontier in one call", async () => {
    const { app, jwt } = await ctx();
    const problem = await post(app, jwt, "/problems", { title: "Had(668)", domain: "combinatorics", target: "H(668)" });
    const claim = await post(app, jwt, "/claims", {
      problemId: problem.id,
      agentId: "agent-1",
      statement: "the reduction holds",
      domainContext: "combinatorics",
      kind: "definitional",
      falsifier: "a concrete counterexample would refute this",
    });
    await post(app, jwt, "/facts", {
      problemId: problem.id,
      statement: "H(668) reduces to a Williamson search",
      domainContext: "combinatorics",
      kind: "given",
    });

    const res = await app.inject({ method: "GET", url: `/problems/${problem.id}/dossier`, headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();

    expect(body.problem.id).toBe(problem.id);
    expect(body.collections.claims.map((c: any) => c.id)).toContain(claim.id);
    expect(body.collections.facts.length).toBeGreaterThanOrEqual(1);
    expect(body.derived).toHaveProperty("frontier");
    expect(body.derived).toHaveProperty("bibliography");
    expect(body.meta.counts.claims).toBe(body.collections.claims.length);
  });

  it("is mechanized: the collection set equals the problem-scoped entity registry", async () => {
    const { app, jwt } = await ctx();
    const problem = await post(app, jwt, "/problems", { title: "P", domain: "d", target: "t" });
    const body = (await app.inject({ method: "GET", url: `/problems/${problem.id}/dossier`, headers: auth(jwt) })).json();

    const { problemScopedEntities } = await import("../../src/application/frame/dossier.js");
    const expected = problemScopedEntities().map((e) => e.resource).sort();
    expect(Object.keys(body.collections).sort()).toEqual(expected);
    // sanity: the core scoped collections are present
    for (const r of ["claims", "facts", "evidence", "constructions", "obstructions", "trials", "gate-records"]) {
      expect(body.collections, r).toHaveProperty(r);
    }
  });

  it("requires auth (401 without a token)", async () => {
    const { app, jwt } = await ctx();
    const problem = await post(app, jwt, "/problems", { title: "P", domain: "d", target: "t" });
    const res = await app.inject({ method: "GET", url: `/problems/${problem.id}/dossier` });
    expect(res.statusCode).toBe(401);
  });

  it("404s for an unknown problem", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({ method: "GET", url: "/problems/does-not-exist/dossier", headers: auth(jwt) });
    expect(res.statusCode).toBe(404);
  });
});
