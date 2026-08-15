// TDD (red) — S7: nothing stops two agents doing the same expensive work.
//
// `resumptions` handles SEQUENTIAL handoff — "here is where I stopped". It says
// nothing about two agents working the same claim at the same time, which is
// exactly the duplicate effort FRAME exists to eliminate. An agent that wants to
// spend an hour on a SAT search has no way to say so, and no way to find out
// someone else already is.
//
// A lease is a COORDINATION SIGNAL, never an authorization boundary. That
// distinction is the whole design: if a lease could block a write, an expired or
// forgotten one would strand the ledger, and the slide from "advisory" to
// "permission" is gradual and each step looks reasonable. So the strongest tests
// here are the ones asserting a lease does NOT stop anything.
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

  const problem = (await post("/problems", { title: `lease ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `l-agent-${sub}`, type: "ai_model" })).json();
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

  const acquire = (frameSessionId: string, subjectId: string, extra: Record<string, unknown> = {}) =>
    post("/leases", { problemId: problem.id, subjectType: "claim", subjectId, frameSessionId, ...extra });

  return { post, get, problem, agent, claim, session, acquire };
}

describe("S7 — advisory leases", () => {
  describe("acquiring", () => {
    it("an uncontended subject is leased, with a holder and an expiry", async () => {
      const { claim, session, acquire } = await ctx("acquire");
      const c = await claim("worth an hour of SAT time");
      const s = await session();

      const res = await acquire(s.id, c.id);

      expect(res.statusCode, res.body).toBe(201);
      const lease = res.json();
      expect(lease.subjectId).toBe(c.id);
      expect(lease.frameSessionId).toBe(s.id);
      expect(new Date(lease.expiresAt).getTime()).toBeGreaterThan(Date.now());
    });

    it("a second session is refused, and TOLD WHO holds it and until when", async () => {
      // A refusal that does not name the holder is useless — the agent cannot
      // decide whether to wait, work elsewhere, or ask.
      const { claim, session, acquire } = await ctx("contended");
      const c = await claim("contended claim");
      const mine = await session();
      const theirs = await session();
      await acquire(mine.id, c.id);

      const res = await acquire(theirs.id, c.id);

      expect(res.statusCode, res.body).toBe(409);
      const body = res.json();
      expect(body.code).toBe("ER:LSE");
      expect(body.retryable).toBe(true);
      expect(body.remediation.action).toBe("wait_retry");
      expect(body.remediation.retryAfter).toBeGreaterThan(0);
      expect(JSON.stringify(body)).toContain(mine.id);
    });

    it("the holder re-acquiring is idempotent, not a conflict with itself", async () => {
      const { claim, session, acquire } = await ctx("reacquire");
      const c = await claim("my own claim");
      const s = await session();
      const first = await acquire(s.id, c.id);

      const again = await acquire(s.id, c.id);

      expect(again.statusCode, again.body).toBe(201);
      expect(again.json().id).toBe(first.json().id);
    });

    it("different subjects do not contend", async () => {
      const { claim, session, acquire } = await ctx("distinct");
      const a = await claim("one");
      const b = await claim("two");
      const mine = await session();
      const theirs = await session();

      expect((await acquire(mine.id, a.id)).statusCode).toBe(201);
      expect((await acquire(theirs.id, b.id)).statusCode).toBe(201);
    });
  });

  describe("expiry — a lease must never outlive its usefulness", () => {
    it("an EXPIRED lease is reclaimable by anyone, with no operator action", async () => {
      // The failure mode this prevents: an agent dies holding a lease and the
      // claim is unworkable until a human intervenes.
      const { claim, session, acquire } = await ctx("expired");
      const c = await claim("abandoned by a dead agent");
      const dead = await session();
      const alive = await session();
      expect((await acquire(dead.id, c.id, { ttlSeconds: 1 })).statusCode).toBe(201);

      await new Promise((r) => setTimeout(r, 1100));

      const res = await acquire(alive.id, c.id);
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().frameSessionId).toBe(alive.id);
    });

    it("renewing extends the expiry", async () => {
      const { post, claim, session, acquire } = await ctx("renew");
      const c = await claim("long job");
      const s = await session();
      const lease = (await acquire(s.id, c.id, { ttlSeconds: 60 })).json();

      const renewed = await post(`/leases/${lease.id}/renew`, { ttlSeconds: 600, frameSessionId: s.id });

      expect(renewed.statusCode, renewed.body).toBe(200);
      expect(new Date(renewed.json().expiresAt).getTime()).toBeGreaterThan(
        new Date(lease.expiresAt).getTime(),
      );
    });

    it("only the holder may renew", async () => {
      const { post, claim, session, acquire } = await ctx("renew-other");
      const c = await claim("not yours");
      const mine = await session();
      const theirs = await session();
      const lease = (await acquire(mine.id, c.id)).json();

      const res = await post(`/leases/${lease.id}/renew`, { ttlSeconds: 600, frameSessionId: theirs.id });

      expect(res.statusCode, res.body).toBe(409);
    });

    it("releasing frees the subject immediately", async () => {
      const { post, claim, session, acquire } = await ctx("release");
      const c = await claim("finished early");
      const mine = await session();
      const theirs = await session();
      const lease = (await acquire(mine.id, c.id, { ttlSeconds: 3600 })).json();

      expect((await post(`/leases/${lease.id}/release`, { frameSessionId: mine.id })).statusCode).toBe(200);

      expect((await acquire(theirs.id, c.id)).statusCode, "released means available").toBe(201);
    });
  });

  describe("ADVISORY — a lease coordinates, it never authorizes", () => {
    it("a claim held by ANOTHER session is still writable", async () => {
      // If this ever fails, leases have become a permission system and an
      // expired one can strand work. This is the load-bearing test of S7.
      const { post, problem, agent, claim, session, acquire } = await ctx("advisory-write");
      const c = await claim("leased but not locked");
      const holder = await session();
      await acquire(holder.id, c.id, { ttlSeconds: 3600 });

      const write = await post("/evidence", {
        problemId: problem.id,
        claimId: c.id,
        supports: true,
        kind: "derivation",
        evidenceType: "E:PRF",
        addedByAgentId: agent.id,
        addedAt: new Date().toISOString(),
        note: "written by someone who holds no lease",
      });

      expect(write.statusCode, write.body).toBe(201);
    });

    it("an EXPIRED lease blocks nothing either", async () => {
      const { post, problem, agent, claim, session, acquire } = await ctx("advisory-expired");
      const c = await claim("stale lease");
      const holder = await session();
      await acquire(holder.id, c.id, { ttlSeconds: 1 });
      await new Promise((r) => setTimeout(r, 1100));

      const write = await post("/evidence", {
        problemId: problem.id,
        claimId: c.id,
        supports: true,
        kind: "derivation",
        evidenceType: "E:PRF",
        addedByAgentId: agent.id,
        addedAt: new Date().toISOString(),
        note: "expiry must never orphan work",
      });

      expect(write.statusCode, write.body).toBe(201);
    });

    it("a leased claim can still be patched by a non-holder", async () => {
      const { post, problem, agent, claim, session, acquire } = await ctx("advisory-patch");
      const c = await claim("still editable");
      const holder = await session();
      await acquire(holder.id, c.id, { ttlSeconds: 3600 });

      const { app, signTestJwt } = await getRouteHarness();
      const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub: "advisory-patch" });
      const patched = await app.inject({
        method: "PATCH",
        url: `/claims/${c.id}`,
        headers: { authorization: `Bearer ${jwt}` },
        payload: { confidenceLevel: "moderate", changedByAgentId: agent.id },
      });

      expect(patched.statusCode, patched.body).toBe(200);
      expect(problem.id).toBeTruthy();
      expect(post).toBeTruthy();
    });
  });

  describe("seeing who is working on what", () => {
    it("a problem's live leases are listable", async () => {
      const { get, problem, claim, session, acquire } = await ctx("list");
      const a = await claim("one");
      const b = await claim("two");
      const s = await session();
      await acquire(s.id, a.id, { ttlSeconds: 3600 });

      const res = await get(`/problems/${problem.id}/leases`);

      expect(res.statusCode, res.body).toBe(200);
      const held = res.json().leases as any[];
      expect(held.map((l) => l.subjectId)).toContain(a.id);
      expect(held.map((l) => l.subjectId)).not.toContain(b.id);
    });

    it("expired leases do not appear as held", async () => {
      const { get, problem, claim, session, acquire } = await ctx("list-expired");
      const c = await claim("was held");
      const s = await session();
      await acquire(s.id, c.id, { ttlSeconds: 1 });
      await new Promise((r) => setTimeout(r, 1100));

      const held = (await get(`/problems/${problem.id}/leases`)).json().leases as any[];
      expect(held.map((l) => l.subjectId)).not.toContain(c.id);
    });
  });
});
