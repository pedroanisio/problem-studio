// TDD (red) — S5: the sweep clears revalidation state PROBLEM-WIDE.
//
//   src/application/frame/sweep.ts
//     .set({ dirty: false, dirtiedAt: null })
//     .where(eq(claims.problemId, problemId))     // ← for EVERYONE
//
// So agent A's sweep erases the flags that put claims into agent B's bounded
// review queue (slate.ts: critical ∪ dirty ∪ quarantined). Safety survives —
// B's disposition is still `unreviewed` and the use gate still blocks premise
// use — but the ADR-0013 guarantee degrades from "every claim dirtied since
// YOUR last revalidation" to "since ANYONE's", which is a different and weaker
// promise, and nothing tells B it happened.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { premiseSession } from "../_helpers/premiseSession.js";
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

  const problem = (await post("/problems", { title: `dirty ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `d-agent-${sub}`, type: "ai_model" })).json();
  const claim = async (statement: string) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement,
        domainContext: "meta",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();
  /** Two independent sessions over one problem — the multi-agent shape. */
  const session = async () =>
    (
      await post("/frame-sessions", {
        problemId: problem.id,
        agentId: agent.id,
        formalizationLevel: "FL-2",
        startedAt: iso,
      })
    ).json();
  /** Dirty a claim by adding evidence to it (cascadeDirty fires). */
  const dirty = (claimId: string) =>
    post("/evidence", {
      problemId: problem.id,
      claimId,
      supports: true,
      kind: "derivation",
      evidenceType: "E:PRF",
      addedByAgentId: agent.id,
      addedAt: new Date().toISOString(),
      note: "dirties the claim",
    });
  const queue = async (sessionId: string) =>
    (await get(`/frame-sessions/${sessionId}/slate`)).json().reviewQueue as string[];
  const sweep = (payload: Record<string, unknown> = {}) => post(`/problems/${problem.id}/sweep`, payload);

  return { post, patch, get, problem, agent, claim, session, dirty, queue, sweep, premiseSession };
}

describe("S5 — revalidation is per session", () => {
  it("one session's sweep does NOT empty another session's review queue", async () => {
    // The defect, stated as a test.
    const { claim, session, dirty, queue, sweep } = await ctx("isolation");
    const c = await claim("a claim that will be touched");
    const a = await session();
    const b = await session();
    await dirty(c.id);

    expect(await queue(a.id), "A should see the dirtied claim").toContain(c.id);
    expect(await queue(b.id), "B should see it too").toContain(c.id);

    // A revalidates. B did not.
    expect((await sweep({ frameSessionId: a.id })).statusCode).toBe(200);

    expect(await queue(a.id), "A swept, so A's queue clears").not.toContain(c.id);
    expect(await queue(b.id), "B did NOT sweep — B's queue must be untouched").toContain(c.id);
  });

  it("a claim dirtied AFTER a session's sweep returns to that session's queue", async () => {
    const { claim, session, dirty, queue, sweep } = await ctx("resurface");
    const c = await claim("a claim touched twice");
    const a = await session();

    await dirty(c.id);
    await sweep({ frameSessionId: a.id });
    expect(await queue(a.id)).not.toContain(c.id);

    await dirty(c.id);
    expect(await queue(a.id), "a change after my sweep is mine to review").toContain(c.id);
  });

  it("each session's sweep advances only its own watermark", async () => {
    const { claim, session, dirty, queue, sweep } = await ctx("independent");
    const c = await claim("shared claim");
    const a = await session();
    const b = await session();

    await dirty(c.id);
    await sweep({ frameSessionId: b.id });

    expect(await queue(b.id)).not.toContain(c.id);
    expect(await queue(a.id), "B swept, not A").toContain(c.id);

    await sweep({ frameSessionId: a.id });
    expect(await queue(a.id)).not.toContain(c.id);
  });

  it("the session exposes when it last revalidated", async () => {
    const { get, session, sweep } = await ctx("watermark");
    const a = await session();

    const before = (await get(`/frame-sessions/${a.id}`)).json();
    expect(before.revalidatedAt ?? null).toBe(null);

    await sweep({ frameSessionId: a.id });

    const after = (await get(`/frame-sessions/${a.id}`)).json();
    expect(after.revalidatedAt, "a swept session records its watermark").toBeTruthy();
  });

  it("a critical or quarantined claim stays in the queue regardless of the watermark", async () => {
    // The bounded-review rule is critical ∪ dirty ∪ quarantined; only the dirty
    // term becomes session-relative.
    const { patch, agent, claim, session, queue, sweep } = await ctx("critical");
    const c = await claim("a critical claim");
    await patch(`/claims/${c.id}`, { critical: true, changedByAgentId: agent.id });
    const a = await session();

    await sweep({ frameSessionId: a.id });

    expect(await queue(a.id), "critical is unconditional").toContain(c.id);
  });

  it("a sweep with no session still settles the problem-level flag", async () => {
    // Backwards compatible: `claims.dirty` keeps its documented meaning
    // ("unsettled since the problem's last sweep"); only the QUEUE moved.
    const { get, claim, dirty, sweep } = await ctx("sessionless");
    const c = await claim("a claim");
    await dirty(c.id);
    expect((await get(`/claims/${c.id}`)).json().dirty).toBe(true);

    expect((await sweep()).statusCode).toBe(200);

    expect((await get(`/claims/${c.id}`)).json().dirty ?? false).toBe(false);
  });

  it("dirtiedAt survives the sweep — it is when the claim last changed, not a flag", async () => {
    // The per-session comparison needs a monotonic marker. Nulling it on sweep
    // would make every session's watermark meaningless.
    const { get, claim, dirty, sweep } = await ctx("monotonic");
    const c = await claim("a claim");
    await dirty(c.id);
    const dirtiedAt = (await get(`/claims/${c.id}`)).json().dirtiedAt;
    expect(dirtiedAt).toBeTruthy();

    await sweep();

    expect((await get(`/claims/${c.id}`)).json().dirtiedAt).toBe(dirtiedAt);
  });
});
