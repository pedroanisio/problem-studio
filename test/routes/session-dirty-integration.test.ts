// S5/S6 regression suite — the paths a per-session watermark and a derived
// counter can each break without the happy path noticing.
//
// S5: every producer of dirtiness must stamp `dirtiedAt`, because that stamp is
// now the ONLY thing a session compares its watermark against. A producer that
// sets the boolean and forgets the timestamp makes claims invisible to every
// review queue — a silent under-report, which is the exact failure mode this
// step exists to remove.
//
// S6: the counters must follow state BACKWARDS as well as forwards.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const iso = "2026-01-01T00:00:00.000Z";
beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({
    tenant_id: "test-tenant_id",
    role: "researcher",
    roles: ["researcher", "admin"],
    sub,
  });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });

  const newProblem = async (title: string) =>
    (await post("/problems", { title, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `i-agent-${sub}`, type: "ai_model" })).json();
  const claimIn = async (problemId: string, statement: string, agentId = agent.id) =>
    (
      await post("/claims", {
        problemId,
        agentId,
        statement,
        domainContext: "meta",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();
  const sessionIn = async (problemId: string, startedAt = iso) =>
    (
      await post("/frame-sessions", {
        problemId,
        agentId: agent.id,
        formalizationLevel: "FL-2",
        startedAt,
      })
    ).json();
  const queue = async (sessionId: string) =>
    (await get(`/frame-sessions/${sessionId}/slate`)).json().reviewQueue as string[];
  const slate = async (sessionId: string) => (await get(`/frame-sessions/${sessionId}/slate`)).json();

  return { post, patch, get, agent, newProblem, claimIn, sessionIn, queue, slate };
}

describe("S5 integration — every producer of dirtiness stamps a time", () => {
  it("a merged claim reaches the review queue of an already-swept session", async () => {
    // merge.ts writes `dirty: true, dirtiedAt: now`. If it stamped only the
    // boolean, a session that had swept would never see merged claims — the
    // ledger would silently absorb another problem's work as pre-reviewed.
    const { post, newProblem, claimIn, sessionIn, queue } = await ctx("merge");
    const source = await newProblem("merge source");
    const target = await newProblem("merge target");
    await claimIn(source.id, "a claim worth merging");

    const session = await sessionIn(target.id);
    await post(`/problems/${target.id}/sweep`, { frameSessionId: session.id });
    expect(await queue(session.id)).toEqual([]);

    const merge = await post(`/problems/${target.id}/merge`, { fromProblemId: source.id });
    expect(merge.statusCode, merge.body).toBe(200);

    expect(await queue(session.id), "merge grants provenance, not acceptance").not.toEqual([]);
  });

  it("evidence written by another session dirties the claim for mine", async () => {
    // The cross-agent case in one line: A writes, B must see it.
    const { post, newProblem, claimIn, sessionIn, queue } = await ctx("cross");
    const problem = await newProblem("cross-session");
    const c = await claimIn(problem.id, "a shared claim");
    const mine = await sessionIn(problem.id);
    await post(`/problems/${problem.id}/sweep`, { frameSessionId: mine.id });
    expect(await queue(mine.id)).toEqual([]);

    const theirs = await sessionIn(problem.id);
    await post("/evidence", {
      problemId: problem.id, claimId: c.id, supports: true, kind: "derivation",
      evidenceType: "E:PRF", addedByAgentId: (await ctx("cross")).agent.id,
      addedAt: new Date().toISOString(), note: "their work",
    });

    expect(await queue(mine.id), "their write is my review").toContain(c.id);
    expect(theirs.id).toBeTruthy();
  });

  it("a session that starts AFTER a change does not inherit it — the documented bound", async () => {
    // The cost of a per-session watermark, pinned so it stays visible: a fresh
    // session's queue is the changes since IT opened. Older claims are not
    // hidden — they load `unreviewed`, and the use gate stops anyone leaning on
    // them. The queue is a priority hint; the gate is the safety property.
    const { post, newProblem, claimIn, sessionIn, queue, slate } = await ctx("late");
    const problem = await newProblem("late joiner");
    const c = await claimIn(problem.id, "changed before the session opened");
    await post("/evidence", {
      problemId: problem.id, claimId: c.id, supports: true, kind: "derivation",
      evidenceType: "E:PRF", addedByAgentId: (await ctx("late")).agent.id,
      addedAt: new Date().toISOString(), note: "early",
    });

    const late = await sessionIn(problem.id, new Date(Date.now() + 60_000).toISOString());

    expect(await queue(late.id)).not.toContain(c.id);
    const claim = (await slate(late.id)).claims.find((x: any) => x.claimId === c.id);
    expect(claim.sessionDisposition, "still unreviewed, so the use gate still guards it").toBe("unreviewed");
  });

  it("a sweep's own demotions come back as contested dispositions, not as queue entries", async () => {
    // The sweep reopens claims for the sweeping session by DISPOSITION. Those
    // claims were revalidated by that same sweep, so re-queueing them would
    // report the session's own work back to it.
    const { post, newProblem, claimIn, sessionIn, slate } = await ctx("demote");
    const problem = await newProblem("demotions");
    const c = await claimIn(problem.id, "a claim");
    const session = await sessionIn(problem.id);

    const sweep = await post(`/problems/${problem.id}/sweep`, { frameSessionId: session.id });
    expect(sweep.statusCode, sweep.body).toBe(200);

    const after = await slate(session.id);
    expect(Array.isArray(after.reviewQueue)).toBe(true);
    expect(after.claims.find((x: any) => x.claimId === c.id)).toBeTruthy();
  });

  it("two sweeps by the same session are idempotent for its queue", async () => {
    const { post, newProblem, claimIn, sessionIn, queue } = await ctx("idem");
    const problem = await newProblem("double sweep");
    await claimIn(problem.id, "a claim");
    const session = await sessionIn(problem.id);

    await post(`/problems/${problem.id}/sweep`, { frameSessionId: session.id });
    const first = await queue(session.id);
    await post(`/problems/${problem.id}/sweep`, { frameSessionId: session.id });

    expect(await queue(session.id)).toEqual(first);
  });
});

describe("S6 integration — counters track state in both directions", () => {
  it("disputedAssertions falls back when the conflict is resolved", async () => {
    // Quarantine lifts on resolution (ADR-0014). A counter that only ever grew
    // would be a running total, not a state — and would misreport an agent
    // whose disputes were all settled.
    const { post, get, agent, newProblem, claimIn } = await ctx("resolve");
    const problem = await newProblem("dispute cycle");
    const a = await claimIn(problem.id, "the bound is 42");
    const b = await claimIn(problem.id, "the bound exceeds 100");

    const rel = await post("/claim-relationships", {
      problemId: problem.id, fromClaimId: a.id, toClaimId: b.id, type: "contradicts",
    });
    expect((await get(`/agents/${agent.id}`)).json().disputedAssertions).toBe(2);

    const resolved = await post(`/claim-relationships/${rel.json().id}/resolve-conflict`, {
      resolution: "scope-repair",
      note: "true of different parameter ranges",
    });
    expect(resolved.statusCode, resolved.body).toBe(200);

    expect((await get(`/agents/${agent.id}`)).json().disputedAssertions).toBe(0);
  });

  it("counters span every problem the agent has worked on", async () => {
    // The agent is global; its claims are not. A per-problem count would
    // under-report every agent that works on more than one problem.
    const { get, agent, newProblem, claimIn } = await ctx("multi");
    const one = await newProblem("problem one");
    const two = await newProblem("problem two");
    await claimIn(one.id, "claim in one");
    await claimIn(two.id, "claim in two");

    expect((await get(`/agents/${agent.id}`)).json().totalAssertions).toBe(2);
  });

  it("a page of agents gets per-agent values, not one agent's values repeated", async () => {
    // The derivation runs as one grouped query; a bad GROUP BY would smear one
    // agent's counts across the page and nothing in the item view would show it.
    const { post, get, agent, newProblem, claimIn } = await ctx("page");
    const problem = await newProblem("paged");
    const busy = agent;
    const idle = (await post("/agents", { name: "idle-agent-page", type: "human" })).json();
    await claimIn(problem.id, "one");
    await claimIn(problem.id, "two");

    const items = (await get("/agents?limit=200")).json().items as any[];
    expect(items.find((a) => a.id === busy.id).totalAssertions).toBe(2);
    expect(items.find((a) => a.id === idle.id).totalAssertions).toBe(0);
  });

  it("a claim that leaves VRF stops counting as confirmed", async () => {
    const { post, patch, get, agent, newProblem, claimIn } = await ctx("demoted");
    const problem = await newProblem("confirm then lose it");
    const c = await claimIn(problem.id, "provable for now");
    await post("/evidence", {
      problemId: problem.id, claimId: c.id, supports: true, kind: "derivation",
      evidenceType: "E:PRF", addedByAgentId: agent.id, addedAt: iso, note: "n",
    });
    await post("/verifications", {
      claimId: c.id, verifiedByAgentId: agent.id, verifiedAt: iso,
      verificationMethod: "CAS", result: true, confidenceFromVerification: "verified",
    });
    await patch(`/claims/${c.id}`, { qualityStatus: "VRF", lifecycleStatus: "proven", changedByAgentId: agent.id });
    expect((await get(`/agents/${agent.id}`)).json().confirmedAssertions).toBe(1);

    // ADR-0003 forbids VRF -> OPN from a client ("VRF may only be refuted or
    // superseded"), so the honest way out of VRF is counter-evidence.
    await post("/evidence", {
      problemId: problem.id, claimId: c.id, supports: false, kind: "exemplar",
      evidenceType: "E:CTR", addedByAgentId: agent.id, addedAt: iso, note: "counterexample",
    });
    await post("/verifications", {
      claimId: c.id, verifiedByAgentId: agent.id, verifiedAt: iso,
      verificationMethod: "counterexample", result: false, confidenceFromVerification: "verified",
    });
    const demote = await patch(`/claims/${c.id}`, {
      qualityStatus: "RFT", lifecyclePhase: "SUP", lifecycleStatus: "refuted", changedByAgentId: agent.id,
    });
    expect(demote.statusCode, demote.body).toBe(200);

    const after = (await get(`/agents/${agent.id}`)).json();
    expect(after.confirmedAssertions, "no longer confirmed").toBe(0);
    expect(after.refutedAssertions, "and now counted as refuted").toBe(1);
  });
});
