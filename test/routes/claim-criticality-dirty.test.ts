// TDD (red) — ADR-0013: criticality + dirty propagation (VISION v2 "Review
// Must Be Bounded to Be Real"). Any change to a claim's evidence, sets, or
// state marks it AND everything justified by it dirty; the sweep revalidates
// and clears; the slate's reviewQueue = critical ∪ dirty.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { premiseSession } from "../_helpers/premiseSession.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const iso = "2026-01-01T00:00:00.000Z";
beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `Dirty ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `d-agent-${sub}`, type: "ai_model" })).json();
  const claim = async (statement: string, extra: Record<string, unknown> = {}) =>
    (
      await post("/claims", { problemId: problem.id, agentId: agent.id, statement, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this", ...extra })
    ).json();
  const evidence = (claimId: string) =>
    post("/evidence", {
      problemId: problem.id, claimId, supports: true, kind: "derivation", evidenceType: "E:PRF",
      addedByAgentId: agent.id, addedAt: iso, note: "n",
    });
  return { post, patch, get, problem, agent, claim, evidence };
}

describe("criticality + dirty propagation (ADR-0013)", () => {
  it("critical round-trips; a fresh claim is not dirty", async () => {
    const { claim, get } = await ctx("critical");
    const c = await claim("a critical result", { critical: true });
    const fetched = (await get(`/claims/${c.id}`)).json();
    expect(fetched.critical).toBe(true);
    expect(fetched.dirty ?? false).toBe(false);
  });

  it("adding evidence dirties the claim AND its dependents through justification sets", async () => {
    const { post, get, problem, agent, claim, evidence } = await ctx("cascade");
    const premise = await claim("the premise");
    const goal = await claim("the goal");
    const bystander = await claim("unrelated");
    const premises = premiseSession(post, problem.id, agent.id);
    await post("/justification-sets", {
      problemId: problem.id, claimId: goal.id, members: [premise.id],
      frameSessionId: await premises.accept(premise.id),
    });

    await evidence(premise.id);
    expect((await get(`/claims/${premise.id}`)).json().dirty).toBe(true);
    expect((await get(`/claims/${goal.id}`)).json().dirty).toBe(true);
    expect((await get(`/claims/${bystander.id}`)).json().dirty ?? false).toBe(false);
  });

  it("a claim PATCH dirties its dependents through depends_on too", async () => {
    const { post, patch, get, problem, agent, claim } = await ctx("patch");
    const dep = await claim("dependency");
    const main = await claim("dependent");
    const premises = premiseSession(post, problem.id, agent.id);
    await post("/claim-relationships", {
      problemId: problem.id, fromClaimId: main.id, toClaimId: dep.id, type: "depends_on",
      frameSessionId: await premises.accept(dep.id),
    });
    await patch(`/claims/${dep.id}`, { qualityStatus: "CNJ", changedByAgentId: agent.id });
    expect((await get(`/claims/${main.id}`)).json().dirty).toBe(true);
  });

  it("the sweep revalidates and clears dirty across the problem", async () => {
    const { post, get, problem, claim, evidence } = await ctx("clear");
    const c = await claim("to be cleaned");
    await evidence(c.id);
    expect((await get(`/claims/${c.id}`)).json().dirty).toBe(true);
    await post(`/problems/${problem.id}/sweep`, {});
    expect((await get(`/claims/${c.id}`)).json().dirty ?? false).toBe(false);
  });

  it("the slate's reviewQueue = critical ∪ dirty (bounded review)", async () => {
    const { post, get, problem, agent, claim, evidence } = await ctx("queue");
    const crit = await claim("critical one", { critical: true });
    const dirt = await claim("dirtied one");
    const plain = await claim("plain one");
    await post(`/problems/${problem.id}/sweep`, {}); // clean everything first
    await evidence(dirt.id);
    const session = (
      await post("/frame-sessions", { problemId: problem.id, agentId: agent.id, formalizationLevel: "FL-2", startedAt: iso })
    ).json();
    const slate = (await get(`/frame-sessions/${session.id}/slate`)).json();
    expect(slate.reviewQueue).toEqual(expect.arrayContaining([crit.id, dirt.id]));
    expect(slate.reviewQueue).not.toContain(plain.id);
  });
});
