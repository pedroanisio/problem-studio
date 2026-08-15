// TDD (red) — ADR-0012: the justification-set resource + set-aware sweep +
// strengthNow in the slate. AND within a set, OR across sets; acyclicity is
// structural (through sets AND depends_on edges combined).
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
  const problem = (await post("/problems", { title: `JSet ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `js-agent-${sub}`, type: "ai_model" })).json();
  const claim = async (statement: string, extra: Record<string, unknown> = {}) =>
    (
      await post("/claims", { problemId: problem.id, agentId: agent.id, statement, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this", ...extra })
    ).json();
  // ADR-0021: these suites use sets as fixtures, so the session gate is
  // satisfied here rather than exercised (see test/routes/session-required.test.ts).
  const premises = premiseSession(post, problem.id, agent.id);
  const jset = async (claimId: string, members: string[]) =>
    post("/justification-sets", {
      problemId: problem.id,
      claimId,
      members,
      frameSessionId: await premises.accept(...members),
    });
  const makeVrf = async (c: { id: string }) => {
    await post("/evidence", {
      problemId: problem.id, claimId: c.id, supports: true, kind: "derivation", evidenceType: "E:PRF",
      addedByAgentId: agent.id, addedAt: iso, note: "n",
    });
    await post("/verifications", {
      claimId: c.id, verifiedByAgentId: agent.id, verifiedAt: iso, verificationMethod: "CAS",
      result: true, confidenceFromVerification: "verified",
    });
    const r = await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: agent.id });
    if (r.statusCode !== 200) throw new Error(`makeVrf: ${r.body}`);
  };
  const makeRft = async (c: { id: string }) => {
    await post("/evidence", {
      problemId: problem.id, claimId: c.id, supports: false, kind: "exemplar", evidenceType: "E:CTR",
      addedByAgentId: agent.id, addedAt: iso, note: "contrary",
    });
    await post("/verifications", {
      claimId: c.id, verifiedByAgentId: agent.id, verifiedAt: iso, verificationMethod: "counterexample",
      result: false, confidenceFromVerification: "verified",
    });
    const r = await patch(`/claims/${c.id}`, { qualityStatus: "RFT", lifecyclePhase: "SUP", lifecycleStatus: "refuted", changedByAgentId: agent.id });
    if (r.statusCode !== 200) throw new Error(`makeRft: ${r.body}`);
  };
  return { post, patch, get, problem, agent, claim, jset, premises, makeVrf, makeRft };
}

describe("justification-set resource (ADR-0012)", () => {
  it("creates and round-trips a set; unknown members are refused (STRICT refs)", async () => {
    const { post, problem, claim, jset, get, premises } = await ctx("crud");
    const a = await claim("goal");
    const b = await claim("route one premise");
    const created = await jset(a.id, [b.id]);
    expect(created.statusCode, created.body).toBe(201);
    expect((await get(`/justification-sets/${created.json().id}`)).json().members).toEqual([b.id]);

    // Straight to the endpoint: pre-disposing "nope" is impossible by design
    // (it resolves to no claim), and the refusal under test is the set write's.
    const dangling = await post("/justification-sets", {
      problemId: problem.id, claimId: a.id, members: ["nope"], frameSessionId: await premises.id(),
    });
    expect([404, 422]).toContain(dangling.statusCode);
  });

  it("refuses self-membership and cycles through sets", async () => {
    const { claim, jset } = await ctx("acyclic");
    const a = await claim("A");
    const b = await claim("B");
    const selfRef = await jset(a.id, [a.id]);
    expect(selfRef.statusCode, selfRef.body).toBe(422);

    expect((await jset(a.id, [b.id])).statusCode).toBe(201);
    const cycle = await jset(b.id, [a.id]);
    expect(cycle.statusCode, cycle.body).toBe(422);
  });

  it("refuses a cycle formed jointly with depends_on edges", async () => {
    const { post, problem, claim, jset, premises } = await ctx("joint");
    const a = await claim("A");
    const b = await claim("B");
    expect(
      (await post("/claim-relationships", { problemId: problem.id, fromClaimId: a.id, toClaimId: b.id, type: "depends_on", frameSessionId: await premises.accept(b.id) })).statusCode,
    ).toBe(201);
    const cycle = await jset(b.id, [a.id]);
    expect(cycle.statusCode, cycle.body).toBe(422);
  });
});

describe("set-aware sweep (OR semantics, E2E)", () => {
  it("a claim survives while one route is healthy; demotes when the last route falls", async () => {
    const { post, get, problem, claim, jset, makeVrf, makeRft } = await ctx("or");
    const goal = await claim("the goal");
    const r1 = await claim("route one");
    const r2 = await claim("route two");
    await jset(goal.id, [r1.id]);
    await jset(goal.id, [r2.id]);
    await makeVrf(r1);
    await makeVrf(r2);
    await makeVrf(goal);

    await makeRft(r1);
    let report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(report.demotions.find((d: { claimId: string }) => d.claimId === goal.id)).toBeUndefined();

    await makeRft(r2);
    report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    const demotion = report.demotions.find((d: { claimId: string }) => d.claimId === goal.id);
    expect(demotion, JSON.stringify(report.demotions)).toBeDefined();
    expect(demotion.causes).toEqual(expect.arrayContaining([r1.id, r2.id]));
    expect((await get(`/claims/${goal.id}`)).json().qualityStatus).toBe("OPN");
  });
});

describe("strengthNow in the slate (ADR-0012)", () => {
  it("derives min-through-set / max-across-sets and surfaces it per claim", async () => {
    const { post, get, problem, agent, claim, jset } = await ctx("strength");
    const goal = await claim("strength goal");
    const cheap = await claim("cited premise");
    const strong = await claim("checked premise");
    await jset(goal.id, [cheap.id]);
    await jset(goal.id, [strong.id]);
    const evidence = (claimId: string, evidenceType: string) =>
      post("/evidence", {
        problemId: problem.id, claimId, supports: true, kind: "derivation", evidenceType,
        addedByAgentId: agent.id, addedAt: iso, note: "n",
      });
    await evidence(goal.id, "E:PRF");
    await evidence(cheap.id, "E:REF");
    await evidence(strong.id, "E:CMP");
    const session = (
      await post("/frame-sessions", { problemId: problem.id, agentId: agent.id, formalizationLevel: "FL-2", startedAt: iso })
    ).json();
    const slate = (await get(`/frame-sessions/${session.id}/slate`)).json();
    const row = (id: string) => slate.claims.find((c: { claimId: string }) => c.claimId === id);
    expect(row(cheap.id).strengthNow).toBe("cited");
    expect(row(strong.id).strengthNow).toBe("checked");
    expect(row(goal.id).strengthNow).toBe("checked");
  });
});
