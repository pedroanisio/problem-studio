// TDD (red) — A6: nothing answers "what is the state of this system, and of its
// rules?"
//
// Every piece exists and none of them are assembled. `GET /frame/laws` lists the
// rules but knows nothing about the ledger. `/metrics` counts refusals but is a
// Prometheus text scrape, not an answer. Conformance findings live per problem.
// An operator asking whether this deployment is healthy has to visit three
// surfaces and do the join by hand.
//
// The bullet that keeps this honest is the LAST one: coverage. A report saying
// "no divergence found" while silently omitting the nine laws nothing checks is
// the same lie as a green test that asserts nothing, in a nicer format. So the
// contract this suite pins hardest is that **"no divergence" and "not checked"
// are distinguishable in a single call**.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { LAW_IDS, LAW_REGISTRY } from "../../src/domain/laws.js";
import { DETECTED_LAWS } from "../../src/domain/conformance.js";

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

  const problem = (await post("/problems", { title: `st ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `st-agent-${sub}`, type: "ai_model" })).json();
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

  const state = async () => {
    const res = await get("/system/state");
    return { res, body: res.statusCode === 200 ? res.json() : null };
  };
  return { app, headers, post, patch, get, problem, agent, claim, state };
}

async function provedThenVoided(c: Awaited<ReturnType<typeof ctx>>) {
  const target = await c.claim("a claim that will lose its support");
  const ev = (
    await c.post("/evidence", {
      problemId: c.problem.id,
      claimId: target.id,
      evidenceType: "E:PRF",
      kind: "derivation",
      strength: "checked",
      supports: true,
      addedByAgentId: c.agent.id,
      addedAt: new Date().toISOString(),
      note: "a proof",
    })
  ).json();
  await c.post("/verifications", {
    claimId: target.id,
    verifiedByAgentId: c.agent.id,
    verifiedAt: new Date().toISOString(),
    verificationMethod: "recheck",
    result: true,
    confidenceFromVerification: "high",
  });
  await c.patch(`/claims/${target.id}`, { qualityStatus: "VRF", changedByAgentId: c.agent.id });
  await c.patch(`/evidence/${ev.id}`, { lifecycle: "voided", voidNote: "the harness was wrong" });
  return target;
}

describe("A6 — the system-state read model", () => {
  it("answers in ONE call", async () => {
    const c = await ctx("one-call");
    const { res, body } = await c.state();
    expect(res.statusCode, res.body).toBe(200);
    for (const section of ["rules", "coverage", "ledger", "divergence"]) {
      expect(body, `missing section: ${section}`).toHaveProperty(section);
    }
  });

  it("requires authentication — the ledger section is tenant data", async () => {
    // Unlike /frame/laws and /frame/vocabulary, this is not public reference
    // data: it counts a tenant's claims.
    const { app } = await getRouteHarness();
    expect((await app.inject({ method: "GET", url: "/system/state" })).statusCode).toBe(401);
  });

  describe("the rules — derived from A1, never restated", () => {
    it("lists every law in the registry and nothing else", async () => {
      // A hand-written list beside the registry would rot, which is the failure
      // mode the registry exists to prevent.
      const { body } = await ctx("rules-list").then((c) => c.state());
      expect(body.rules.map((r: any) => r.id).sort()).toEqual([...LAW_IDS].sort());
    });

    it("says, per law, whether it has a gate, a detector and a backstop", async () => {
      const { body } = await ctx("rules-fields").then((c) => c.state());
      for (const rule of body.rules) {
        expect(rule.enforcedBy, `${rule.id}.enforcedBy`).toBeTruthy();
        expect(rule, `${rule.id}.detector`).toHaveProperty("detector");
        expect(rule, `${rule.id}.backstop`).toHaveProperty("backstop");
      }
      const c2 = body.rules.find((r: any) => r.id === "C2");
      expect(c2.title).toBe(LAW_REGISTRY["C2"].title);
    });

    it("says how often each law has FIRED, so a vestigial gate is visible", async () => {
      // A2 counts refusals by law. Until detectors cover everything, a refusal
      // rate of flat zero is the only signal that separates "nobody tried" from
      // "this gate stopped working".
      const c = await ctx("rules-fired");
      // A premise-bearing write with no session: one methodic-doubt refusal.
      const a = await c.claim("goal");
      const b = await c.claim("premise");
      await c.post("/justification-sets", { problemId: c.problem.id, claimId: a.id, members: [b.id] });

      const { body } = await c.state();
      const law = body.rules.find((r: any) => r.id === "VISION:methodic-doubt");
      expect(law.refusals, "a law that just fired must show it").toBeGreaterThan(0);
    });
  });

  describe("the coverage — the section that keeps the rest honest", () => {
    it("distinguishes 'no divergence' from 'NOT CHECKED'", async () => {
      // THE contract of this step. A clean ledger and an unchecked law both
      // produce zero findings; a view that could not tell them apart would
      // report a system as healthy when most of its rules are unenforced
      // outside the write path.
      const { body } = await ctx("coverage-honest").then((c) => c.state());
      expect(body.divergence.openFindings).toBe(0);
      expect(body.coverage.undetected.length, "some laws have no detector at all").toBeGreaterThan(0);
      expect(body.coverage.undetected).toEqual(
        expect.arrayContaining(LAW_IDS.filter((id) => !DETECTED_LAWS.includes(id))),
      );
    });

    it("counts detectors and backstops from the registry, not from a literal", async () => {
      const { body } = await ctx("coverage-derived").then((c) => c.state());
      expect(body.coverage.total).toBe(LAW_IDS.length);
      expect(body.coverage.withDetector).toBe(DETECTED_LAWS.length);
      expect(body.coverage.withDetector + body.coverage.undetected.length).toBe(LAW_IDS.length);
      expect(body.coverage.withBackstop + body.coverage.unbacked.length).toBe(LAW_IDS.length);
    });

    it("reports fullBackstops separately — three partial constraints are not coverage", async () => {
      const { body } = await ctx("coverage-full").then((c) => c.state());
      expect(body.coverage.fullBackstops).toBe(0);
      expect(body.coverage.withBackstop).toBeGreaterThan(0);
    });
  });

  describe("the ledger", () => {
    it("counts claims by quality status", async () => {
      const c = await ctx("ledger-status");
      await c.claim("one");
      await c.claim("two");
      const { body } = await c.state();
      expect(body.ledger.claims.ASR).toBeGreaterThanOrEqual(2);
    });

    it("counts quarantined and dirty claims", async () => {
      const { body } = await ctx("ledger-flags").then((c) => c.state());
      expect(typeof body.ledger.quarantined).toBe("number");
      expect(typeof body.ledger.dirty).toBe("number");
    });

    it("counts claims awaiting review per OPEN session", async () => {
      // ADR-0022's per-session watermark: a claim that changed after a session's
      // last revalidation is unreviewed FOR THAT SESSION. Aggregating it
      // problem-wide would restore exactly the bug ADR-0022 fixed.
      const c = await ctx("ledger-sessions");
      const session = (
        await c.post("/frame-sessions", {
          problemId: c.problem.id,
          agentId: c.agent.id,
          formalizationLevel: "FL-2",
          startedAt: "2026-01-01T00:00:00.000Z",
        })
      ).json();
      await c.claim("something to review");

      const { body } = await c.state();
      const row = body.ledger.openSessions.find((s: any) => s.frameSessionId === session.id);
      expect(row, "an open session must appear").toBeDefined();
      expect(typeof row.unreviewed).toBe("number");
    });

    it("counts a session's unreviewed queue against ITS OWN watermark", async () => {
      // ADR-0022. Two sessions on one problem can disagree about what is
      // unreviewed, and must: aggregating problem-wide is the exact bug ADR-0022
      // fixed. The sweeping session advances; the other does not.
      const c = await ctx("ledger-watermarks");
      const open = async () =>
        (
          await c.post("/frame-sessions", {
            problemId: c.problem.id,
            agentId: c.agent.id,
            formalizationLevel: "FL-2",
            startedAt: "2026-01-01T00:00:00.000Z",
          })
        ).json();
      const sweeper = await open();
      const bystander = await open();
      await c.claim("something that changed");

      await c.post(`/problems/${c.problem.id}/sweep`, { frameSessionId: sweeper.id });

      const sessions = (await c.state()).body.ledger.openSessions;
      const swept = sessions.find((s: any) => s.frameSessionId === sweeper.id);
      const other = sessions.find((s: any) => s.frameSessionId === bystander.id);
      expect(swept.revalidatedAt, "the sweeping session advanced its watermark").toBeTruthy();
      expect(other.revalidatedAt, "the bystander did not").toBeNull();
    });

    it("omits a CLOSED session from the queue", async () => {
      // A session is closed when it records a verdict or a termination reason —
      // the same test the session-boundary law uses. A closed session has no
      // review queue to report.
      const c = await ctx("ledger-closed");
      const session = (
        await c.post("/frame-sessions", {
          problemId: c.problem.id,
          agentId: c.agent.id,
          formalizationLevel: "FL-2",
          startedAt: "2026-01-01T00:00:00.000Z",
        })
      ).json();
      expect((await c.state()).body.ledger.openSessions.some((s: any) => s.frameSessionId === session.id)).toBe(true);

      const closed = await c.patch(`/frame-sessions/${session.id}`, { terminationReason: "TM-1" });
      expect(closed.statusCode, closed.body).toBe(200);

      expect((await c.state()).body.ledger.openSessions.some((s: any) => s.frameSessionId === session.id)).toBe(false);
    });

    it("counts only THIS tenant's ledger", async () => {
      const c = await ctx("ledger-tenant");
      await c.claim("mine");
      const { app, signTestJwt } = await getRouteHarness();
      const otherJwt = await signTestJwt({ tenant_id: "other-tenant", role: "researcher", roles: ["researcher"], sub: "o" });
      const other = (
        await app.inject({ method: "GET", url: "/system/state", headers: { authorization: `Bearer ${otherJwt}` } })
      ).json();

      const mine = (await c.state()).body;
      expect(mine.ledger.claims.ASR).toBeGreaterThan(0);
      expect(other.ledger.claims.ASR ?? 0, "another tenant must not see this ledger").toBe(0);
    });
  });

  describe("the divergence", () => {
    it("reports zero open findings before anything has been reconciled", async () => {
      const { body } = await ctx("div-zero").then((c) => c.state());
      expect(body.divergence.openFindings).toBe(0);
      expect(body.divergence.byLaw).toEqual({});
      expect(body.divergence.oldestObservedAt).toBeNull();
    });

    it("reports open findings by law after a run", async () => {
      const c = await ctx("div-after");
      await provedThenVoided(c);
      await c.post(`/problems/${c.problem.id}/reconcile`, {});

      const { body } = await c.state();
      expect(body.divergence.openFindings).toBeGreaterThan(0);
      expect(body.divergence.byLaw["ADR-0011:evidence-lifecycle"]).toBeGreaterThan(0);
    });

    it("reports the AGE of the oldest open finding", async () => {
      // "How long has this been wrong" is the question that separates a fresh
      // bug from rot, and the only reason findings are persisted at all.
      const c = await ctx("div-age");
      await provedThenVoided(c);
      await c.post(`/problems/${c.problem.id}/reconcile`, {});

      const { body } = await c.state();
      expect(body.divergence.oldestObservedAt).toBeTruthy();
      expect(typeof body.divergence.oldestAgeSeconds).toBe("number");
      expect(body.divergence.oldestAgeSeconds).toBeGreaterThanOrEqual(0);
    });

    it("does NOT count a resolved finding as open", async () => {
      // Asserted as a DELTA: /system/state is tenant-wide by design, and sibling
      // tests in this file share the tenant. A global zero would be asserting
      // test isolation, not the behaviour.
      const c = await ctx("div-resolved");
      const baseline = (await c.state()).body.divergence;
      await provedThenVoided(c);
      await c.post(`/problems/${c.problem.id}/reconcile`, {});
      const opened = (await c.state()).body.divergence;
      expect(opened.openFindings).toBeGreaterThan(baseline.openFindings);

      await c.post(`/problems/${c.problem.id}/sweep`, {});
      await c.post(`/problems/${c.problem.id}/reconcile`, {});

      const after = (await c.state()).body.divergence;
      expect(after.openFindings, "a repaired divergence stops being open").toBe(baseline.openFindings);
      // The history is still there — closed, not deleted.
      expect(after.resolvedFindings).toBeGreaterThan(baseline.resolvedFindings);
    });

    it("names which laws could NOT have produced a finding, beside the count", async () => {
      // The join a reader would otherwise have to do by hand, and would skip.
      const c = await ctx("div-unchecked");
      await c.post(`/problems/${c.problem.id}/reconcile`, {});
      const { body } = await c.state();

      expect(body.divergence.uncheckedLaws).toEqual(
        expect.arrayContaining(LAW_IDS.filter((id) => !DETECTED_LAWS.includes(id))),
      );
      for (const law of body.divergence.uncheckedLaws) {
        expect(body.divergence.byLaw[law], `${law} is unchecked and cannot have findings`).toBeUndefined();
      }
    });
  });
});
