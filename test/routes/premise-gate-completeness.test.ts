// Batch E — the premise gate must cover every way a claim BECOMES a premise.
//
// ADR-0013 shipped use-forces-disposition and ADR-0014 shipped conflict
// quarantine, but both hang off one write path (justification sets) behind one
// guard (`frameSessionId != null`). That leaves two ways to lean on a claim the
// ledger says you may not lean on:
//
//   E1  OMIT THE SESSION. `enforceUseGate` returns early when no
//       `frameSessionId` is declared — and the QUARANTINE check sits after that
//       return. ADR-0014 says a quarantined claim is "unusable as premises until
//       resolved", which is not session-relative: dropping one optional field
//       from the request body should not lift a contradiction quarantine.
//
//   E2  USE THE OTHER EDGE. ADR-0012 makes `depends_on` relationships an
//       IMPLICIT justification set with exactly the semantics of an explicit one
//       (src/domain/sweep.ts `setsByClaim`). The same epistemic act — building
//       on a claim — is gated through one API and ungated through the other.
//
// `implies`/`supports`/`contradicts` are NOT justification (sweep.ts derives
// sets from `depends_on` alone) and must stay ungated: a `contradicts` edge onto
// a quarantined claim is how a conflict gets recorded and resolved, so gating it
// would make quarantine unescapable.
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
  const problem = (await post("/problems", { title: `premise-gate ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `pg-agent-${sub}`, type: "ai_model" })).json();
  const claim = async (statement: string) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement,
        domainContext: "meta",
        kind: "empirical",
        falsifier: "exhibit a concrete counterexample input",
      })
    ).json();
  const contradicts = (a: string, b: string) =>
    post("/claim-relationships", { problemId: problem.id, fromClaimId: a, toClaimId: b, type: "contradicts" });
  const relate = (from: string, to: string, type: string, extra: Record<string, unknown> = {}) =>
    post("/claim-relationships", { problemId: problem.id, fromClaimId: from, toClaimId: to, type, ...extra });
  const session = async () =>
    (
      await post("/frame-sessions", {
        problemId: problem.id,
        agentId: agent.id,
        formalizationLevel: "FL-2",
        startedAt: iso,
      })
    ).json();
  /** A quarantined claim: asserting `contradicts` quarantines BOTH parties. */
  const quarantined = async () => {
    const a = await claim("the bound is 42");
    const b = await claim("the bound exceeds 100");
    const rel = await contradicts(a.id, b.id);
    expect(rel.statusCode).toBe(201);
    expect((await get(`/claims/${a.id}`)).json().quarantined).toBe(true);
    return Object.assign(a, { conflictId: rel.json().id });
  };
  /** ADR-0021: a premise-bearing write must name a session in which the
   *  premise is 'accepted'. Fixtures that build a CLEAN edge now say so. */
  const acceptedSession = async (...claimIds: string[]) => {
    const fs = await session();
    for (const claimId of claimIds) {
      const res = await post("/session-assessments", { frameSessionId: fs.id, claimId, disposition: "accepted" });
      expect(res.statusCode, res.body).toBe(201);
    }
    return fs;
  };
  return { app, post, patch, get, problem, agent, claim, contradicts, relate, session, acceptedSession, quarantined };
}

describe("E1 — quarantine does not depend on declaring a session", () => {
  it("refuses a justification set built on a quarantined member even with no frameSessionId", async () => {
    const { post, problem, claim, quarantined } = await ctx("e1-no-session");
    const bad = await quarantined();
    const goal = await claim("a downstream goal");

    // No frameSessionId: the disposition rule is session-relative and stays off,
    // but the quarantine is a property of the CLAIM, not of the session.
    const res = await post("/justification-sets", {
      problemId: problem.id,
      claimId: goal.id,
      members: [bad.id],
    });

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.law).toBe("VISION:contradiction");
    expect(body.violations[0].rule).toBe("conflict-quarantine");
    expect(body.remediation).toEqual({ action: "resolve_conflict", claimIds: [bad.id] });
  });

  // INVERTED by ADR-0021 (S4): a session-less premise-bearing write used to
  // succeed over clean members. That was the hole. What matters now is that the
  // two refusals stay DISTINGUISHABLE — a clean-but-undeclared premise is a
  // `session-required`, never a quarantine, so the agent is not sent to resolve
  // a conflict that does not exist.
  it("refuses a session-less write over clean members as session-required, NOT as quarantine", async () => {
    const { post, problem, claim } = await ctx("e1-clean");
    const goal = await claim("goal");
    const premise = await claim("an unreviewed but unconflicted premise");

    const res = await post("/justification-sets", {
      problemId: problem.id,
      claimId: goal.id,
      members: [premise.id],
    });

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.law).toBe("VISION:methodic-doubt");
    expect(body.violations[0].rule).toBe("session-required");
    expect(body.remediation.action).toBe("dispose_claim");
  });

  it("and once the session is declared and the premise accepted, the same write lands", async () => {
    const { post, problem, claim, acceptedSession } = await ctx("e1-clean-ok");
    const goal = await claim("goal");
    const premise = await claim("an unreviewed but unconflicted premise");
    const fs = await acceptedSession(premise.id);

    const res = await post("/justification-sets", {
      problemId: problem.id,
      claimId: goal.id,
      members: [premise.id],
      frameSessionId: fs.id,
    });

    expect(res.statusCode, res.body).toBe(201);
  });
});

describe("E2 — depends_on is justification, so it carries the same gate", () => {
  it("refuses a depends_on edge onto a quarantined claim", async () => {
    const { relate, claim, quarantined } = await ctx("e2-quarantine");
    const bad = await quarantined();
    const dependent = await claim("a claim that would lean on the conflicted one");

    const res = await relate(dependent.id, bad.id, "depends_on");

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.law).toBe("VISION:contradiction");
    expect(body.remediation).toEqual({ action: "resolve_conflict", claimIds: [bad.id] });
  });

  it("refuses a depends_on edge onto an unreviewed claim when the write declares its session", async () => {
    const { relate, claim, session } = await ctx("e2-disposition");
    const premise = await claim("unreviewed premise");
    const dependent = await claim("dependent claim");
    const fs = await session();

    const res = await relate(dependent.id, premise.id, "depends_on", { frameSessionId: fs.id });

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.law).toBe("VISION:methodic-doubt");
    expect(body.violations[0].rule).toBe("use-forces-disposition");
    expect(body.remediation).toEqual({
      action: "dispose_claim",
      claimIds: [premise.id],
      frameSessionId: fs.id,
      disposition: "accepted",
    });
  });

  it("allows the depends_on edge once the premise is accepted in that session", async () => {
    const { post, relate, claim, session } = await ctx("e2-accepted");
    const premise = await claim("premise to accept");
    const dependent = await claim("dependent claim");
    const fs = await session();
    expect(
      (await post("/session-assessments", { frameSessionId: fs.id, claimId: premise.id, disposition: "accepted" }))
        .statusCode,
    ).toBe(201);

    const res = await relate(dependent.id, premise.id, "depends_on", { frameSessionId: fs.id });

    expect(res.statusCode, res.body).toBe(201);
  });

  // INVERTED by ADR-0021 (S4): the session used to be consumed for gating and
  // dropped, so the ledger could not say which session had leaned on what. A
  // depends_on edge now RECORDS it.
  it("records the acting session on the depends_on relationship row", async () => {
    const { get, relate, claim, acceptedSession } = await ctx("e2-transient");
    const premise = await claim("premise");
    const dependent = await claim("dependent");
    const fs = await acceptedSession(premise.id);

    const created = await relate(dependent.id, premise.id, "depends_on", { frameSessionId: fs.id });
    expect(created.statusCode, created.body).toBe(201);

    const row = (await get(`/claim-relationships/${created.json().id}`)).json();
    expect(row.frameSessionId).toBe(fs.id);
  });

  it("but a contradicts edge records NO session — it is ungated, so a session there would imply a review that never happened", async () => {
    const { get, contradicts, claim } = await ctx("e2-contradicts-session");
    const a = await claim("one view");
    const b = await claim("the opposing view");

    const created = await contradicts(a.id, b.id);
    expect(created.statusCode, created.body).toBe(201);

    expect((await get(`/claim-relationships/${created.json().id}`)).json().frameSessionId).toBeUndefined();
  });
});

describe("E2 — only justification edges are gated", () => {
  it("permits a contradicts edge onto a quarantined claim — that is how conflicts get recorded", async () => {
    const { relate, claim, quarantined } = await ctx("e2-contradicts");
    const bad = await quarantined();
    const other = await claim("a third, conflicting view");

    const res = await relate(other.id, bad.id, "contradicts");

    expect(res.statusCode, res.body).toBe(201);
  });

  it("permits implies and supports edges onto a quarantined claim (they carry no justification)", async () => {
    const { relate, claim, quarantined } = await ctx("e2-non-justification");
    const bad = await quarantined();
    const other = await claim("a related claim");

    expect((await relate(other.id, bad.id, "implies")).statusCode).toBe(201);
    expect((await relate(other.id, bad.id, "supports")).statusCode).toBe(201);
  });
});

describe("E — the update path is gated too, and the instruction is followable", () => {
  it("refuses a PATCH that turns a non-justification edge INTO depends_on onto a quarantined claim", async () => {
    const { patch, relate, claim, quarantined } = await ctx("e-update-type");
    const bad = await quarantined();
    const other = await claim("a claim that starts out merely related");
    const created = await relate(other.id, bad.id, "implies");
    expect(created.statusCode, created.body).toBe(201);

    const patched = await patch(`/claim-relationships/${created.json().id}`, { type: "depends_on" });

    expect(patched.statusCode, patched.body).toBe(422);
    expect(patched.json().remediation).toEqual({ action: "resolve_conflict", claimIds: [bad.id] });
  });

  it("refuses a PATCH that repoints an existing depends_on edge at a quarantined claim", async () => {
    const { patch, relate, claim, acceptedSession, quarantined } = await ctx("e-update-target");
    const bad = await quarantined();
    const clean = await claim("a clean premise");
    const dependent = await claim("a dependent claim");
    const fs = await acceptedSession(clean.id);
    const created = await relate(dependent.id, clean.id, "depends_on", { frameSessionId: fs.id });
    expect(created.statusCode, created.body).toBe(201);

    const patched = await patch(`/claim-relationships/${created.json().id}`, { toClaimId: bad.id });

    expect(patched.statusCode, patched.body).toBe(422);
    expect(patched.json().remediation).toEqual({ action: "resolve_conflict", claimIds: [bad.id] });
  });

  it("accepts the same depends_on write once the conflict is resolved — the remediation works", async () => {
    const { post, relate, claim, acceptedSession, quarantined } = await ctx("e-followable");
    const bad = await quarantined();
    const dependent = await claim("a dependent claim");
    // The quarantine must win over the session rule: a conflicted premise is
    // refused with resolve_conflict even though a session IS declared.
    const fs = await acceptedSession(bad.id);

    const refused = await relate(dependent.id, bad.id, "depends_on", { frameSessionId: fs.id });
    expect(refused.statusCode).toBe(422);
    expect(refused.json().remediation.action).toBe("resolve_conflict");

    // Perform exactly the instruction the envelope gave.
    const resolved = await post(`/claim-relationships/${bad.conflictId}/resolve-conflict`, {
      resolution: "scope-repair",
      note: "the two claims were true of different parameter ranges",
    });
    expect(resolved.statusCode, resolved.body).toBe(200);

    const retried = await relate(dependent.id, bad.id, "depends_on", { frameSessionId: fs.id });
    expect(retried.statusCode, retried.body).toBe(201);
  });

  it("gates a justification-set UPDATE on quarantine with no session declared", async () => {
    const { post, patch, problem, claim, acceptedSession, quarantined } = await ctx("e-set-update");
    const bad = await quarantined();
    const goal = await claim("goal");
    const clean = await claim("a clean premise");
    const fs = await acceptedSession(clean.id);
    const set = await post("/justification-sets", {
      problemId: problem.id, claimId: goal.id, members: [clean.id], frameSessionId: fs.id,
    });
    expect(set.statusCode, set.body).toBe(201);

    const patched = await patch(`/justification-sets/${set.json().id}`, { members: [bad.id] });

    expect(patched.statusCode, patched.body).toBe(422);
    expect(patched.json().remediation).toEqual({ action: "resolve_conflict", claimIds: [bad.id] });
  });
});
