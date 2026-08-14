// TDD (red) — ADR-0014: contradiction is an event (VISION v2). Asserting a
// `contradicts` relationship quarantines BOTH claims (unusable as premises
// until resolved), fires ClaimConflictRaised, and resolution — scope repair
// first — is recorded on the relationship and clears the quarantine.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { outboxEvents } from "../_helpers/outbox.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const iso = "2026-01-01T00:00:00.000Z";
beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `Conflict ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `cf-agent-${sub}`, type: "ai_model" })).json();
  const claim = async (statement: string, extra: Record<string, unknown> = {}) =>
    (
      await post("/claims", {
        problemId: problem.id, agentId: agent.id, statement, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this",
        falsifier: "exhibit a concrete counterexample input", ...extra,
      })
    ).json();
  const contradicts = (a: string, b: string) =>
    post("/claim-relationships", { problemId: problem.id, fromClaimId: a, toClaimId: b, type: "contradicts" });
  const session = async () =>
    (
      await post("/frame-sessions", {
        problemId: problem.id, agentId: agent.id, formalizationLevel: "FL-2", startedAt: iso,
      })
    ).json();
  return { post, get, problem, agent, claim, contradicts, session };
}

describe("contradiction as an event (ADR-0014)", () => {
  // ADR-0016: quarantine is not a field the writer can correct — the conflict
  // must be resolved first. The refusal names both parties so the agent can act.
  it("tells an agent to resolve the conflict when a quarantined claim is used as a premise", async () => {
    const { post, problem, claim, contradicts, session } = await ctx("quarantine-remediation");
    const a = await claim("the bound is 42");
    const b = await claim("the bound exceeds 100");
    expect((await contradicts(a.id, b.id)).statusCode).toBe(201);
    const goal = await claim("a downstream goal");
    const fs = await session();

    const gated = await post("/justification-sets", {
      problemId: problem.id, claimId: goal.id, members: [a.id], frameSessionId: fs.id,
    });

    expect(gated.statusCode, gated.body).toBe(422);
    const body = gated.json();
    expect(body.law).toBe("VISION:contradiction");
    expect(body.violations[0].rule).toBe("conflict-quarantine");
    expect(body.remediation).toEqual({ action: "resolve_conflict", claimIds: [a.id] });
  });

  it("asserting contradicts quarantines both claims and fires ClaimConflictRaised", async () => {
    const { get, claim, contradicts } = await ctx("raise");
    const a = await claim("the bound is 42");
    const b = await claim("the bound exceeds 100");
    const rel = await contradicts(a.id, b.id);
    expect(rel.statusCode, rel.body).toBe(201);

    expect((await get(`/claims/${a.id}`)).json().quarantined).toBe(true);
    expect((await get(`/claims/${b.id}`)).json().quarantined).toBe(true);
    expect((await outboxEvents("ClaimConflictRaised")).length, "ClaimConflictRaised must fire").toBeGreaterThan(0);
  });

  it("a quarantined claim cannot serve as a premise EVEN when accepted (quarantine outranks disposition)", async () => {
    const { post, problem, agent, claim, contradicts } = await ctx("premise");
    const a = await claim("side A");
    const b = await claim("side B");
    const goal = await claim("built on A");
    await contradicts(a.id, b.id);
    const session = (
      await post("/frame-sessions", { problemId: problem.id, agentId: agent.id, formalizationLevel: "FL-2", startedAt: iso })
    ).json();
    await post("/session-assessments", { frameSessionId: session.id, claimId: a.id, disposition: "accepted" });
    const gated = await post("/justification-sets", {
      problemId: problem.id, claimId: goal.id, members: [a.id], frameSessionId: session.id,
    });
    expect(gated.statusCode, gated.body).toBe(422);
    expect(gated.body).toContain("quarantin");
  });

  it("resolution (scope repair) is recorded on the relationship, clears quarantine, and fires ClaimConflictResolved", async () => {
    const { post, get, claim, contradicts } = await ctx("resolve");
    const a = await claim("true of dataset v1");
    const b = await claim("true of dataset v2");
    const rel = (await contradicts(a.id, b.id)).json();

    const bad = await post(`/claim-relationships/${rel.id}/resolve-conflict`, { resolution: "vibes" });
    expect(bad.statusCode).toBe(422);

    const ok = await post(`/claim-relationships/${rel.id}/resolve-conflict`, {
      resolution: "scope-repair",
      note: "A holds for v1, B for v2; scopes corrected",
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().conflictResolution).toBe("scope-repair");
    expect((await get(`/claims/${a.id}`)).json().quarantined).toBe(false);
    expect((await get(`/claims/${b.id}`)).json().quarantined).toBe(false);
    expect((await outboxEvents("ClaimConflictResolved")).length).toBeGreaterThan(0);

    const notConflict = await post(`/claim-relationships/${rel.id}/resolve-conflict`, { resolution: "scope-repair" });
    expect(notConflict.statusCode).toBe(422); // already resolved
  });

  it("the sweep lints potential conflicts: same subject+predicate, different object, not yet linked", async () => {
    const { post, claim, problem } = await ctx("lint");
    const a = await claim("H(668) exists", { subject: "H(668)", predicate: "existence", object: "exists" });
    const b = await claim("H(668) cannot exist", { subject: "H(668)", predicate: "existence", object: "impossible" });
    await claim("unrelated", { subject: "other", predicate: "size", object: "large" });
    const report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(report.potentialConflicts).toHaveLength(1);
    expect(report.potentialConflicts[0].claimIds.sort()).toEqual([a.id, b.id].sort());
  });
});
