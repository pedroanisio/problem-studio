// Integration test for the FRAME Phase 1 read-only RDF mirror over real HTTP.
import { describe, it, expect, beforeEach } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const post = (url: string, payload: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers: auth(jwt) });
  return { app, jwt, post, get };
}

describe("GET /problems/:id/export — RDF/Turtle mirror", () => {
  it("serializes a problem's claims and curated ontology to Turtle", async () => {
    const { post, get } = await ctx();
    const p = (await post("/problems", { title: "Relativity", domain: "physics", target: "t" })).json();
    await post("/entity-equivalences", { problemId: p.id, entityA: "light", entityB: "speedOfLight", confidence: 0.94, assertedByAgentId: "agent-1" });
    await post("/claims", { problemId: p.id, agentId: "agent-1", statement: "Light travels at constant velocity c.", domainContext: "physics", kind: "postulate", falsifier: "a concrete counterexample would refute this", confidenceLevel: "high", subject: "light", predicate: "velocity" });

    const res = await get(`/problems/${p.id}/export`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["content-type"]).toContain("text/turtle");
    const ttl = res.body;
    expect(ttl).toContain("a ap:Problem");
    expect(ttl).toContain('ap:statement "Light travels at constant velocity c."');
    expect(ttl).toContain("ap:about <https://frame.local/entity/light>");
    expect(ttl).toContain("owl:sameAs <https://frame.local/entity/speedoflight>");
  });

  it("returns 404 for an unknown problem", async () => {
    const { get } = await ctx();
    const res = await get("/problems/nope/export");
    expect(res.statusCode, res.body).toBe(404);
  });
});
