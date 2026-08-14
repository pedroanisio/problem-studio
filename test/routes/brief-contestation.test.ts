// TDD (red) — ADR-0010: contestation surfaces in the researcher brief. A
// session may contest claims (Phase 1); the next reader must SEE that without
// crawling sessions — the brief gains a contestation block.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `BriefC ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `briefc-agent-${sub}`, type: "ai_model" })).json();
  const claim = (
    await post("/claims", { problemId: problem.id, agentId: agent.id, statement: `contestable ${sub}`, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this" })
  ).json();
  return { post, get, problem, agent, claim };
}

describe("researcher brief contestation block (ADR-0010)", () => {
  it("lists contested claims with their session count and rationales", async () => {
    const { post, get, problem, agent, claim } = await ctx("listed");
    const session = (
      await post("/frame-sessions", { problemId: problem.id, agentId: agent.id, formalizationLevel: "FL-2", startedAt: new Date().toISOString() })
    ).json();
    await post("/session-assessments", {
      frameSessionId: session.id,
      claimId: claim.id,
      disposition: "contested",
      rationale: "verifier drifted",
    });

    const brief = (await get(`/problems/${problem.id}/brief`)).json();
    expect(brief.contestation).toBeDefined();
    expect(brief.contestation.contestedClaimCount).toBe(1);
    const entry = brief.contestation.entries.find((e: { claimId: string }) => e.claimId === claim.id);
    expect(entry).toBeDefined();
    expect(entry.sessions).toBe(1);
    expect(entry.rationales).toContain("verifier drifted");
  });

  it("accepted/unreviewed dispositions do not appear; empty case reports zero", async () => {
    const { post, get, problem, agent, claim } = await ctx("empty");
    const session = (
      await post("/frame-sessions", { problemId: problem.id, agentId: agent.id, formalizationLevel: "FL-2", startedAt: new Date().toISOString() })
    ).json();
    await post("/session-assessments", { frameSessionId: session.id, claimId: claim.id, disposition: "accepted" });

    const brief = (await get(`/problems/${problem.id}/brief`)).json();
    expect(brief.contestation.contestedClaimCount).toBe(0);
    expect(brief.contestation.entries).toEqual([]);
  });
});
