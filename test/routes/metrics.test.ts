// Integration test for the FRAME §8 metrics endpoint.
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
  const newProblem = async () => (await post("/problems", { title: "P", domain: "d", target: "t" })).json();
  const claim = async (problemId: string, statement: string, kind: string) =>
    (await post("/claims", { problemId, agentId: "agent-1", statement, domainContext: "d", kind, falsifier: "a concrete counterexample would refute this", confidenceLevel: "high" })).json();
  return { post, get, newProblem, claim };
}

describe("GET /problems/:id/metrics", () => {
  it("computes research-quality metrics from stored rows", async () => {
    const { post, get, newProblem, claim } = await ctx();
    const p = await newProblem();
    const h = await claim(p.id, "GR explains the shift.", "hypothesis");
    await claim(p.id, "Mercury precesses.", "empirical");
    await post("/evidence", { problemId: p.id, claimId: h.id, workId: "w1", supports: true, kind: "citation", addedByAgentId: "agent-1", addedAt: "2026-01-01T00:00:00Z", locator: "p.42" });
    await post("/limitations", { problemId: p.id, hypothesisId: h.id, statement: "Ignores quantum gravity.", scope: "interpretive", createdByAgentId: "agent-1" });

    const res = await get(`/problems/${p.id}/metrics`);
    expect(res.statusCode, res.body).toBe(200);
    const b = res.json();
    expect(b.problemId).toBe(p.id);
    expect(b.researchQuality.claimCount).toBe(2);
    expect(b.researchQuality.evidenceDensity).toBe(0.5); // 1 evidence / 2 claims
    expect(b.researchQuality.hypothesisCount).toBe(1);
    expect(b.researchQuality.hypothesesWithLimitation).toBe(1);
    expect(b.researchQuality.limitationHonesty).toBe(1);
    // no dedup verdicts yet for this problem
    expect(b.deduplicationAccuracy.flaggedTotal).toBe(0);
    expect(b.deduplicationAccuracy.precisionProxy).toBeNull();
    expect(b.reliability.note).toBeTruthy();
  });

  it("handles an empty problem (no claims/facts) with null densities", async () => {
    const { get, newProblem } = await ctx();
    const p = await newProblem();
    const res = await get(`/problems/${p.id}/metrics`);
    expect(res.statusCode, res.body).toBe(200);
    const b = res.json();
    expect(b.researchQuality.claimCount).toBe(0);
    expect(b.researchQuality.evidenceDensity).toBeNull();
    expect(b.researchQuality.limitationHonesty).toBeNull();
    expect(b.deduplicationAccuracy.flaggedTotal).toBe(0); // no claim/fact ids → skips the verdict query
  });

  it("returns 404 for an unknown problem", async () => {
    const { get } = await ctx();
    expect((await get("/problems/nope/metrics")).statusCode).toBe(404);
  });
});
