// Route tests for the triple-store surface in DISABLED mode (the harness sets
// no FUSEKI_URL). Proves graceful degradation for curated problem-scoped
// queries and proves raw SPARQL is blocked before it can reach Fuseki.
import { describe, it, expect, beforeEach } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());
const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
  return { post };
}

describe("triple-store routes — disabled (no FUSEKI_URL)", () => {
  it("POST /sparql rejects raw tenant SPARQL instead of checking Fuseki availability", async () => {
    const { post } = await ctx();
    const res = await post("/sparql", { query: "ASK {}" });
    expect(res.statusCode, res.body).toBe(403);
    expect(res.json().title).toBe("forbidden");
    expect(res.json().detail).toContain("Raw SPARQL");
  });

  it("POST /sparql still validates the body (422 before the enablement check)", async () => {
    const { post } = await ctx();
    const res = await post("/sparql", {});
    expect(res.statusCode, res.body).toBe(422);
  });

  it("POST /problems/:id/sync returns 501 when the triple store is not configured", async () => {
    const { post } = await ctx();
    const p = (await post("/problems", { title: "P", domain: "d", target: "t" })).json();
    const res = await post(`/problems/${p.id}/sync`);
    expect(res.statusCode, res.body).toBe(501);
    expect(res.json().title).toBe("not_implemented");
  });

  it("POST /problems/:id/rdf/query accepts only curated query names", async () => {
    const { post } = await ctx();
    const p = (await post("/problems", { title: "P", domain: "d", target: "t" })).json();
    const invalid = await post(`/problems/${p.id}/rdf/query`, { query: "SELECT * WHERE { ?s ?p ?o }" });
    expect(invalid.statusCode, invalid.body).toBe(422);

    const res = await post(`/problems/${p.id}/rdf/query`, { query: "claims" });
    expect(res.statusCode, res.body).toBe(501);
    expect(res.json().title).toBe("not_implemented");
  });
});
