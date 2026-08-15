// Integration test for the FRAME Phase 3 generativeness scorecard endpoint.
import { describe, it, expect, beforeEach } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { premiseSession } from "../_helpers/premiseSession.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());
const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const post = (url: string, payload: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers: auth(jwt) });
  const newProblem = async () => (await post("/problems", { title: "P", domain: "d", target: "t" })).json();
  const claim = async (problemId: string, statement: string, kind: string) =>
    (await post("/claims", { problemId, agentId: "agent-1", statement, domainContext: "physics", kind, falsifier: "a concrete counterexample would refute this", confidenceLevel: "high" })).json();
  // ADR-0021: only depends_on is premise-bearing, so only it declares a session.
  const rel = async (problemId: string, fromClaimId: string, toClaimId: string, type: string) =>
    post("/claim-relationships", {
      problemId,
      fromClaimId,
      toClaimId,
      type,
      ...(type === "depends_on"
        ? { frameSessionId: await premiseSession(post, problemId, "agent-1").accept(toClaimId) }
        : {}),
    });
  return { post, get, newProblem, claim, rel };
}

describe("GET /problems/:id/generativeness", () => {
  it("scores a hypothesis from its related claims and findings (honest nulls for the rest)", async () => {
    const { post, get, newProblem, claim, rel } = await ctx();
    const p = await newProblem();
    const H = await claim(p.id, "General relativity explains the perihelion shift.", "hypothesis");
    const I = await claim(p.id, "Spacetime curves under mass.", "interpretive");
    const P = await claim(p.id, "The equivalence principle holds.", "postulate");
    const X = await claim(p.id, "Mercury precesses 43 arcsec per century.", "empirical");

    await rel(p.id, I.id, H.id, "supports"); // I under H
    await rel(p.id, X.id, H.id, "depends_on"); // X under H
    await rel(p.id, I.id, P.id, "depends_on"); // I derives from postulate
    await post("/findings", { problemId: p.id, statement: "Eclipse confirms deflection.", testsHypothesisId: H.id, outcome: "supports" });

    const res = await get(`/problems/${p.id}/generativeness`);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.count).toBe(1);
    const g = body.hypotheses[0];
    expect(g.hypothesisId).toBe(H.id);
    expect(g.inputCoverage.value).toBeCloseTo(2 / 4, 6); // I,X under H / 4 claims
    expect(g.synthesisPower.value).toBe(1); // I derives from a postulate
    expect(g.frontierExpansion.value).toBe(1); // the one finding supports H
    expect(g.compoundRate.value).toBe(0); // no child hypotheses
    expect(g.closureImprovement.value).toBeNull(); // no citations → not measurable
    expect(g.partial).toBe(true);
    expect(g.availableSubScores).toBe(4);
  });

  it("returns an empty hypothesis list for a problem with no hypotheses", async () => {
    const { get, newProblem, claim } = await ctx();
    const p = await newProblem();
    await claim(p.id, "Just an empirical claim.", "empirical");
    const res = await get(`/problems/${p.id}/generativeness`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().count).toBe(0);
    expect(res.json().hypotheses).toEqual([]);
  });

  it("returns 404 for an unknown problem", async () => {
    const { get } = await ctx();
    expect((await get("/problems/nope/generativeness")).statusCode).toBe(404);
  });
});
