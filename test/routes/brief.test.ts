// Integration test for the FRAME Phase 3 Next Researcher brief endpoint.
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
  return { post, get, newProblem, claim };
}

describe("GET /problems/:id/brief", () => {
  it("summarizes a hypothesis (findings, child, limitation) and problem-level limitations", async () => {
    const { post, get, newProblem, claim } = await ctx();
    const p = await newProblem();
    const H = await claim(p.id, "GR explains the perihelion shift.", "hypothesis");
    const child = await claim(p.id, "Black holes exist.", "hypothesis");
    await post("/claim-relationships", {
      problemId: p.id, fromClaimId: child.id, toClaimId: H.id, type: "depends_on",
      frameSessionId: await premiseSession(post, p.id, "agent-1").accept(H.id),
    });
    await post("/findings", { problemId: p.id, statement: "Eclipse supports it.", testsHypothesisId: H.id, outcome: "supports" });
    await post("/findings", { problemId: p.id, statement: "Galaxy rotation is unclear.", testsHypothesisId: H.id, outcome: "inconclusive" });
    await post("/limitations", { problemId: p.id, hypothesisId: H.id, statement: "Ignores quantum gravity.", scope: "interpretive", createdByAgentId: "agent-1" });
    await post("/limitations", { problemId: p.id, statement: "Problem-level open question.", createdByAgentId: "agent-1" });

    const res = await get(`/problems/${p.id}/brief`);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.problemId).toBe(p.id);
    expect(body.hypothesisCount).toBe(2);
    const h = body.hypotheses.find((x: { hypothesisId: string }) => x.hypothesisId === H.id);
    expect(h.proved.findingsSupporting).toBe(1);
    expect(h.open.findingsInconclusive).toBe(1);
    expect(h.childHypotheses.map((c: { id: string }) => c.id)).toEqual([child.id]);
    expect(h.limitations.map((l: { statement: string }) => l.statement)).toContain("Ignores quantum gravity.");
    expect(h.generativeness).toHaveProperty("total");
    expect(body.problemLimitations.map((l: { statement: string }) => l.statement)).toContain("Problem-level open question.");
  });

  it("returns 404 for an unknown problem", async () => {
    const { get } = await ctx();
    expect((await get("/problems/nope/brief")).statusCode).toBe(404);
  });
});
