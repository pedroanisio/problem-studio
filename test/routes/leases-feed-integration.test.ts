// S7/S8 regression suite — the edges and the integration paths.
//
// The lease invariant that matters is a NEGATIVE one ("no write path consults a
// lease"), and negative invariants rot silently: nothing fails when someone adds
// the first consultation. The architecture guard in
// test/architecture/leases-are-advisory.test.ts pins it statically; these pin
// the behaviour end to end.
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
  const get = (url: string) => app.inject({ method: "GET", url, headers });

  const newProblem = async (title: string) =>
    (await post("/problems", { title, domain: "meta", target: "t" })).json();
  const problem = await newProblem(`lf ${sub}`);
  const agent = (await post("/agents", { name: `lf-agent-${sub}`, type: "ai_model" })).json();
  const claimIn = async (problemId: string, statement: string) =>
    (
      await post("/claims", {
        problemId,
        agentId: agent.id,
        statement,
        domainContext: "meta",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();
  const sessionIn = async (problemId: string) =>
    (
      await post("/frame-sessions", {
        problemId,
        agentId: agent.id,
        formalizationLevel: "FL-2",
        startedAt: iso,
      })
    ).json();
  const dispose = (frameSessionId: string, claimId: string, disposition = "accepted") =>
    post("/session-assessments", { frameSessionId, claimId, disposition });
  const evidence = (problemId: string, claimId: string, note = "n") =>
    post("/evidence", {
      problemId, claimId, supports: true, kind: "derivation", evidenceType: "E:PRF",
      addedByAgentId: agent.id, addedAt: new Date().toISOString(), note,
    });

  return { post, get, problem, agent, newProblem, claimIn, sessionIn, dispose, evidence };
}

describe("S7 integration — the edges of a lease", () => {
  it("a subject from ANOTHER problem is refused, not silently leased", async () => {
    // A lease filed under the wrong problem would be invisible to the list that
    // is supposed to show who is working on what.
    const { post, problem, newProblem, claimIn, sessionIn } = await ctx("wrong-problem");
    const elsewhere = await newProblem("some other problem");
    const stranger = await claimIn(elsewhere.id, "not in this problem");
    const s = await sessionIn(problem.id);

    const res = await post("/leases", {
      problemId: problem.id, subjectType: "claim", subjectId: stranger.id, frameSessionId: s.id,
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().violations[0].rule).toBe("lease-subject-problem-mismatch");
  });

  it("a subject that does not exist is a 404, not a lease on nothing", async () => {
    const { post, problem, sessionIn } = await ctx("ghost");
    const s = await sessionIn(problem.id);

    const res = await post("/leases", {
      problemId: problem.id, subjectType: "claim", subjectId: "no-such-claim", frameSessionId: s.id,
    });

    expect(res.statusCode, res.body).toBe(404);
  });

  it("a TTL beyond the ceiling is refused — a lease long enough to forget is a lock", async () => {
    const { post, problem, claimIn, sessionIn } = await ctx("ttl");
    const c = await claimIn(problem.id, "a claim");
    const s = await sessionIn(problem.id);

    const res = await post("/leases", {
      problemId: problem.id, subjectType: "claim", subjectId: c.id, frameSessionId: s.id,
      ttlSeconds: 999_999,
    });

    expect(res.statusCode, res.body).toBe(422);
  });

  it("renewing an EXPIRED lease is refused — re-acquire instead of asserting a hold you lost", async () => {
    const { post, problem, claimIn, sessionIn } = await ctx("renew-expired");
    const c = await claimIn(problem.id, "a claim");
    const s = await sessionIn(problem.id);
    const lease = (
      await post("/leases", {
        problemId: problem.id, subjectType: "claim", subjectId: c.id, frameSessionId: s.id, ttlSeconds: 1,
      })
    ).json();
    await new Promise((r) => setTimeout(r, 1100));

    const res = await post(`/leases/${lease.id}/renew`, { frameSessionId: s.id, ttlSeconds: 600 });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().violations[0].rule).toBe("lease-not-live");
  });

  it("a released lease can be re-acquired by the original holder", async () => {
    const { post, problem, claimIn, sessionIn } = await ctx("reacquire-after-release");
    const c = await claimIn(problem.id, "a claim");
    const s = await sessionIn(problem.id);
    const acquire = () =>
      post("/leases", { problemId: problem.id, subjectType: "claim", subjectId: c.id, frameSessionId: s.id });
    const lease = (await acquire()).json();
    await post(`/leases/${lease.id}/release`, { frameSessionId: s.id });

    const again = await acquire();

    expect(again.statusCode, again.body).toBe(201);
    expect(again.json().releasedAt ?? null).toBe(null);
  });

  it("acquiring emits an event, so the feed and webhooks see coordination too", async () => {
    const { post, problem, claimIn, sessionIn, dispose, get } = await ctx("lease-event");
    const c = await claimIn(problem.id, "a claim");
    const s = await sessionIn(problem.id);
    await dispose(s.id, c.id);

    await post("/leases", {
      problemId: problem.id, subjectType: "claim", subjectId: c.id, frameSessionId: s.id,
    });

    // LeaseAcquired carries subjectId, which for a claim lease IS a claim id —
    // so a session watching that claim learns someone started work on it.
    const events = (await get(`/frame-sessions/${s.id}/feed`)).json().events as any[];
    expect(events.some((e) => e.eventName === "LeaseAcquired")).toBe(true);
  });
});

describe("S8 integration — the edges of the feed", () => {
  it("an unknown cursor is refused rather than silently restarting the feed", async () => {
    // Silently treating a bad cursor as "from the beginning" would replay
    // everything; treating it as "from now" would skip everything. Both are
    // worse than saying so.
    const { get, problem, claimIn, sessionIn, dispose } = await ctx("bad-cursor");
    const c = await claimIn(problem.id, "a claim");
    const s = await sessionIn(problem.id);
    await dispose(s.id, c.id);

    const res = await get(`/frame-sessions/${s.id}/feed?after=not-a-real-cursor`);

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().violations[0].rule).toBe("unknown-cursor");
  });

  it("a CONTESTED claim is watched too — disposition means engaged, not agreeing", async () => {
    const { get, problem, claimIn, sessionIn, dispose, evidence } = await ctx("contested");
    const c = await claimIn(problem.id, "a claim I doubt");
    const s = await sessionIn(problem.id);
    await dispose(s.id, c.id, "contested");

    await evidence(problem.id, c.id, "new evidence on the doubted claim");

    const events = (await get(`/frame-sessions/${s.id}/feed`)).json().events as any[];
    expect(events.some((e) => (e.claimIds ?? []).includes(c.id))).toBe(true);
  });

  it("limit bounds the page and says there is more", async () => {
    const { get, problem, claimIn, sessionIn, dispose, evidence } = await ctx("limit");
    const c = await claimIn(problem.id, "a busy claim");
    const s = await sessionIn(problem.id);
    await dispose(s.id, c.id);
    for (let i = 0; i < 4; i++) await evidence(problem.id, c.id, `note ${i}`);

    const page = (await get(`/frame-sessions/${s.id}/feed?limit=2`)).json();

    expect(page.events.length).toBe(2);
    expect(page.hasMore).toBe(true);
  });

  it("paging with the cursor walks forward without repeating or skipping", async () => {
    const { get, problem, claimIn, sessionIn, dispose, evidence } = await ctx("paging");
    const c = await claimIn(problem.id, "a busy claim");
    const s = await sessionIn(problem.id);
    await dispose(s.id, c.id);
    for (let i = 0; i < 5; i++) await evidence(problem.id, c.id, `note ${i}`);

    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const query: string = cursor ? `?limit=2&after=${encodeURIComponent(cursor)}` : "?limit=2";
      const body = (await get(`/frame-sessions/${s.id}/feed${query}`)).json();
      if (body.events.length === 0) break;
      seen.push(...body.events.map((e: any) => e.id));
      cursor = body.cursor;
    }

    expect(seen.length).toBeGreaterThan(2);
    expect(new Set(seen).size, "no event returned twice").toBe(seen.length);
  });

  it("polling an empty page does not advance the cursor past unseen events", async () => {
    const { get, problem, claimIn, sessionIn, dispose, evidence } = await ctx("no-skip");
    const c = await claimIn(problem.id, "a claim");
    const s = await sessionIn(problem.id);
    await dispose(s.id, c.id);
    await evidence(problem.id, c.id, "first");
    const cursor = (await get(`/frame-sessions/${s.id}/feed`)).json().cursor as string;

    const idle = (await get(`/frame-sessions/${s.id}/feed?after=${encodeURIComponent(cursor)}`)).json();
    expect(idle.events).toEqual([]);
    expect(idle.cursor, "an empty poll holds its place").toBe(cursor);

    await evidence(problem.id, c.id, "second");
    const next = (await get(`/frame-sessions/${s.id}/feed?after=${encodeURIComponent(idle.cursor)}`)).json();
    expect(next.events.length).toBeGreaterThan(0);
  });

  it("the feed reports how many claims it is watching, so an empty result is legible", async () => {
    const { get, problem, claimIn, sessionIn, dispose } = await ctx("watched");
    const c = await claimIn(problem.id, "a claim");
    const s = await sessionIn(problem.id);

    expect((await get(`/frame-sessions/${s.id}/feed`)).json().watchedClaims).toBe(0);
    await dispose(s.id, c.id);
    expect((await get(`/frame-sessions/${s.id}/feed`)).json().watchedClaims).toBe(1);
  });
});

describe("S7/S8 — the refusal paths", () => {
  it("an unknown frame session cannot hold a lease", async () => {
    const { post, problem, claimIn } = await ctx("ghost-session");
    const c = await claimIn(problem.id, "a claim");

    const res = await post("/leases", {
      problemId: problem.id, subjectType: "claim", subjectId: c.id, frameSessionId: "no-such-session",
    });

    expect(res.statusCode, res.body).toBe(404);
  });

  it("an unknown problem cannot hold a lease", async () => {
    const { post, problem, claimIn, sessionIn } = await ctx("ghost-problem");
    const c = await claimIn(problem.id, "a claim");
    const s = await sessionIn(problem.id);

    const res = await post("/leases", {
      problemId: "no-such-problem", subjectType: "claim", subjectId: c.id, frameSessionId: s.id,
    });

    expect(res.statusCode, res.body).toBe(404);
  });

  it("renewing or releasing an unknown lease is a 404", async () => {
    const { post, problem, sessionIn } = await ctx("ghost-lease");
    const s = await sessionIn(problem.id);

    expect((await post("/leases/no-such-lease/renew", { frameSessionId: s.id })).statusCode).toBe(404);
    expect((await post("/leases/no-such-lease/release", { frameSessionId: s.id })).statusCode).toBe(404);
  });

  it("only the holder may release", async () => {
    const { post, problem, claimIn, sessionIn } = await ctx("release-other");
    const c = await claimIn(problem.id, "a claim");
    const mine = await sessionIn(problem.id);
    const theirs = await sessionIn(problem.id);
    const lease = (
      await post("/leases", { problemId: problem.id, subjectType: "claim", subjectId: c.id, frameSessionId: mine.id })
    ).json();

    const res = await post(`/leases/${lease.id}/release`, { frameSessionId: theirs.id });

    expect(res.statusCode, res.body).toBe(409);
  });

  it("a lease carries an optional note — what you are doing, for the next agent that asks", async () => {
    const { post, get, problem, claimIn, sessionIn } = await ctx("note");
    const c = await claimIn(problem.id, "a claim");
    const s = await sessionIn(problem.id);

    await post("/leases", {
      problemId: problem.id, subjectType: "claim", subjectId: c.id, frameSessionId: s.id,
      note: "running heesch-sat to level 7, ~40 min",
    });

    const held = (await get(`/problems/${problem.id}/leases`)).json().leases as any[];
    expect(held[0].note).toContain("heesch-sat");
  });

  it("an unknown lease subject TYPE is refused by the schema", async () => {
    const { post, problem, claimIn, sessionIn } = await ctx("bad-type");
    const c = await claimIn(problem.id, "a claim");
    const s = await sessionIn(problem.id);

    const res = await post("/leases", {
      problemId: problem.id, subjectType: "obstruction", subjectId: c.id, frameSessionId: s.id,
    });

    expect(res.statusCode, res.body).toBe(422);
  });

  it("the feed refuses a limit beyond its ceiling", async () => {
    const { get, problem, sessionIn } = await ctx("feed-limit");
    const s = await sessionIn(problem.id);

    expect((await get(`/frame-sessions/${s.id}/feed?limit=9999`)).statusCode).toBe(422);
  });

  it("the feed on an unknown session is a 404", async () => {
    const { get } = await ctx("feed-404");
    expect((await get("/frame-sessions/no-such-session/feed")).statusCode).toBe(404);
  });
});
