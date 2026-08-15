// TDD (red) — S4: "use forces disposition" can be skipped by omitting a field.
//
// enforceDispositionGate opens with:
//
//   if (frameSessionId == null || members.length === 0) return;
//
// so a premise-bearing write that declares no acting session is UNGATED. Under
// one operator that is a self-discipline question. With N agents on one ledger
// it is a hole: one agent that omits the field removes the guarantee for
// everyone, because the claim it leaned on was never disposed by anyone.
//
// frameSessionId was also transient — accepted for gating, then deleted before
// the insert (entities.ts transientFields) — so the record could not even show
// which session had leaned on what.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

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

  const problem = (await post("/problems", { title: `session ${sub}`, domain: "occ", target: "t" })).json();
  const agent = (await post("/agents", { name: `sess-agent-${sub}`, type: "ai_model" })).json();
  const claim = async (statement: string) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement,
        domainContext: "occ",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();
  const session = async () =>
    (
      await post("/frame-sessions", {
        problemId: problem.id,
        agentId: agent.id,
        formalizationLevel: "FL-1",
        startedAt: new Date().toISOString(),
      })
    ).json();
  const dispose = (frameSessionId: string, claimId: string, disposition: string) =>
    post("/session-assessments", { frameSessionId, claimId, disposition });

  return { post, patch, get, problem, agent, claim, session, dispose };
}

describe("S4 — a premise-bearing write must declare its acting session", () => {
  it("a justification set with NO frameSessionId is refused", async () => {
    const { post, problem, claim } = await ctx("js-none");
    const a = await claim("A needs session");
    const b = await claim("B needs session");

    const res = await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id] });

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.violations?.[0]?.rule).toBe("session-required");
    expect(body.remediation.action).toBe("dispose_claim");
  });

  it("a depends_on relationship with NO frameSessionId is refused", async () => {
    const { post, problem, claim } = await ctx("rel-none");
    const a = await claim("A dep");
    const b = await claim("B dep");

    const res = await post("/claim-relationships", {
      problemId: problem.id,
      fromClaimId: a.id,
      toClaimId: b.id,
      type: "depends_on",
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().violations?.[0]?.rule).toBe("session-required");
  });

  it("declaring a session still refuses an UNDISPOSED premise — the gate now always runs", async () => {
    const { post, problem, claim, session } = await ctx("js-undisposed");
    const a = await claim("A undisposed");
    const b = await claim("B undisposed");
    const s = await session();

    const res = await post("/justification-sets", {
      problemId: problem.id,
      claimId: a.id,
      members: [b.id],
      frameSessionId: s.id,
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().remediation.action).toBe("dispose_claim");
  });

  it("disposing the premise 'accepted' lets the same write through", async () => {
    const { post, problem, claim, session, dispose } = await ctx("js-accepted");
    const a = await claim("A accepted");
    const b = await claim("B accepted");
    const s = await session();
    expect((await dispose(s.id, b.id, "accepted")).statusCode).toBe(201);

    const res = await post("/justification-sets", {
      problemId: problem.id,
      claimId: a.id,
      members: [b.id],
      frameSessionId: s.id,
    });

    expect(res.statusCode, res.body).toBe(201);
  });

  it("the acting session is PERSISTED, not consumed — the record shows who leaned on what", async () => {
    const { post, get, problem, claim, session, dispose } = await ctx("js-persist");
    const a = await claim("A persist");
    const b = await claim("B persist");
    const s = await session();
    await dispose(s.id, b.id, "accepted");

    const created = (
      await post("/justification-sets", {
        problemId: problem.id,
        claimId: a.id,
        members: [b.id],
        frameSessionId: s.id,
      })
    ).json();

    expect(created.frameSessionId).toBe(s.id);
    expect((await get(`/justification-sets/${created.id}`)).json().frameSessionId).toBe(s.id);
  });

  it("a `contradicts` edge stays UNGATED — recording a contradiction is how a quarantine is resolved", async () => {
    // ADR-0017 keeps this open by design. Requiring a disposed premise to record
    // a contradiction would make conflicts unresolvable.
    const { post, problem, claim } = await ctx("rel-contradicts");
    const a = await claim("A contra");
    const b = await claim("B contra");

    const res = await post("/claim-relationships", {
      problemId: problem.id,
      fromClaimId: a.id,
      toClaimId: b.id,
      type: "contradicts",
    });

    expect(res.statusCode, res.body).toBe(201);
  });

  it("a PATCH that changes members must declare a session too", async () => {
    const { post, patch, problem, claim, session, dispose } = await ctx("js-patch");
    const a = await claim("A patch");
    const b = await claim("B patch");
    const c = await claim("C patch");
    const s = await session();
    await dispose(s.id, b.id, "accepted");
    const set = (
      await post("/justification-sets", {
        problemId: problem.id,
        claimId: a.id,
        members: [b.id],
        frameSessionId: s.id,
      })
    ).json();

    // c is not disposed in this session — the PATCH must be refused, not
    // silently accepted because the row already existed.
    const res = await patch(`/justification-sets/${set.id}`, { members: [c.id], frameSessionId: s.id });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().remediation.action).toBe("dispose_claim");
  });

  it("a non-premise write is unaffected — the requirement is scoped, not blanket", async () => {
    const { post, problem, agent } = await ctx("unaffected");

    const res = await post("/claims", {
      problemId: problem.id,
      agentId: agent.id,
      statement: "a plain claim needs no session",
      domainContext: "occ",
      kind: "empirical",
      falsifier: "a concrete counterexample would refute this",
    });

    expect(res.statusCode, res.body).toBe(201);
  });
});
