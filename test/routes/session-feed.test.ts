// TDD (red) — S8: an agent cannot learn that its own dispositions went stale.
//
// The outbox pushes to external URLs (webhook subscriptions). There is no path
// by which agent B learns "a claim you accepted just changed". So a session
// either re-reads the whole slate on a timer, or works from dispositions that
// quietly stopped being true — which is the same "continuity of assumption"
// FRAME-VISION exists to prevent, arriving by a different road.
//
// The feed is a PULL, scoped to the claims THIS session disposed, over the
// EXISTING outbox. A second event spine would drift from the first, and the
// divergence would be invisible until an event appeared in one and not the other.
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

  const problem = (await post("/problems", { title: `feed ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `f-agent-${sub}`, type: "ai_model" })).json();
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
  const session = async () =>
    (
      await post("/frame-sessions", {
        problemId: problem.id,
        agentId: agent.id,
        formalizationLevel: "FL-2",
        startedAt: iso,
      })
    ).json();
  const accept = (frameSessionId: string, claimId: string) =>
    post("/session-assessments", { frameSessionId, claimId, disposition: "accepted" });
  const evidence = (claimId: string, note = "n") =>
    post("/evidence", {
      problemId: problem.id,
      claimId,
      supports: true,
      kind: "derivation",
      evidenceType: "E:PRF",
      addedByAgentId: agent.id,
      addedAt: new Date().toISOString(),
      note,
    });
  const feed = async (sessionId: string, query = "") =>
    (await get(`/frame-sessions/${sessionId}/feed${query}`)).json();

  return { post, patch, get, problem, agent, claim, session, accept, evidence, feed };
}

describe("S8 — a session-scoped event feed", () => {
  it("reports a change to a claim this session accepted", async () => {
    const { claim, session, accept, evidence, feed } = await ctx("basic");
    const c = await claim("a premise I accepted");
    const s = await session();
    await accept(s.id, c.id);

    await evidence(c.id, "someone else's new evidence");

    const events = (await feed(s.id)).events as any[];
    expect(events.length).toBeGreaterThan(0);
    expect(events.some((e) => (e.claimIds ?? []).includes(c.id))).toBe(true);
  });

  it("says nothing about claims this session never disposed", async () => {
    // The point is a SHORT list an agent can act on, not the firehose.
    const { claim, session, accept, evidence, feed } = await ctx("scoped");
    const mine = await claim("mine");
    const theirs = await claim("not mine");
    const s = await session();
    await accept(s.id, mine.id);

    await evidence(theirs.id, "irrelevant to me");

    const events = (await feed(s.id)).events as any[];
    expect(events.every((e) => !(e.claimIds ?? []).includes(theirs.id))).toBe(true);
  });

  it("a session that has disposed nothing gets an empty feed, not everything", async () => {
    const { claim, session, evidence, feed } = await ctx("empty");
    const c = await claim("a claim");
    const s = await session();

    await evidence(c.id);

    expect((await feed(s.id)).events).toEqual([]);
  });

  it("names the affected claims, so the agent can act without a second lookup", async () => {
    const { claim, session, accept, evidence, feed } = await ctx("names");
    const c = await claim("a premise");
    const s = await session();
    await accept(s.id, c.id);
    await evidence(c.id);

    const events = (await feed(s.id)).events as any[];
    const hit = events.find((e) => (e.claimIds ?? []).includes(c.id));
    expect(hit.eventName).toBeTruthy();
    expect(hit.occurredAt).toBeTruthy();
    expect(hit.id).toBeTruthy();
  });

  it("a cursor returns only what happened after it", async () => {
    const { claim, session, accept, evidence, feed } = await ctx("cursor");
    const c = await claim("a premise");
    const s = await session();
    await accept(s.id, c.id);
    await evidence(c.id, "first");

    const first = (await feed(s.id)).events as any[];
    expect(first.length).toBeGreaterThan(0);
    const cursor = (await feed(s.id)).cursor as string;
    expect(cursor).toBeTruthy();

    const empty = (await feed(s.id, `?after=${encodeURIComponent(cursor)}`)).events as any[];
    expect(empty).toEqual([]);

    await evidence(c.id, "second");
    const next = (await feed(s.id, `?after=${encodeURIComponent(cursor)}`)).events as any[];
    expect(next.length).toBeGreaterThan(0);
  });

  it("a contradiction on an accepted claim reaches the feed", async () => {
    // The event an agent most needs: a premise it is leaning on got quarantined.
    const { post, problem, claim, session, accept, feed } = await ctx("conflict");
    const a = await claim("the bound is 42");
    const b = await claim("the bound exceeds 100");
    const s = await session();
    await accept(s.id, a.id);

    const rel = await post("/claim-relationships", {
      problemId: problem.id, fromClaimId: a.id, toClaimId: b.id, type: "contradicts",
    });
    expect(rel.statusCode, rel.body).toBe(201);

    const events = (await feed(s.id)).events as any[];
    expect(events.some((e) => e.eventName === "ClaimConflictRaised")).toBe(true);
  });

  it("the feed is a read — polling it changes nothing", async () => {
    const { claim, session, accept, evidence, feed } = await ctx("idempotent");
    const c = await claim("a premise");
    const s = await session();
    await accept(s.id, c.id);
    await evidence(c.id);

    const once = (await feed(s.id)).events as any[];
    const twice = (await feed(s.id)).events as any[];

    expect(twice.map((e: any) => e.id)).toEqual(once.map((e: any) => e.id));
  });
});
