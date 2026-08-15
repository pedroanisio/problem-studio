// TDD (red) — ADR-0013: use forces disposition (VISION v2). No claim may
// serve as a premise in NEW work while unreviewed in the acting session:
// a justification-set write that declares its frameSessionId is gated on
// every member being 'accepted' there — the refusal names the members, which
// IS the promotion to the review queue.
//
// ADR-0021 (S4) closed the escape hatch this file used to assert: a write that
// declared NO session used to be ungated, so omitting one optional field
// skipped the rule entirely. The acting session is now REQUIRED on a
// premise-bearing write, and PERSISTED rather than consumed.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const iso = "2026-01-01T00:00:00.000Z";
beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `UseGate ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `u-agent-${sub}`, type: "ai_model" })).json();
  const claim = async (statement: string) =>
    (
      await post("/claims", { problemId: problem.id, agentId: agent.id, statement, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this" })
    ).json();
  const session = (
    await post("/frame-sessions", { problemId: problem.id, agentId: agent.id, formalizationLevel: "FL-2", startedAt: iso })
  ).json();
  return { post, get, problem, agent, claim, session };
}

describe("use-forces-disposition (ADR-0013)", () => {
  it("building on unreviewed members with a declared session is refused, naming them", async () => {
    const { post, problem, claim, session } = await ctx("refuse");
    const goal = await claim("goal");
    const premise = await claim("unreviewed premise");
    const gated = await post("/justification-sets", {
      problemId: problem.id, claimId: goal.id, members: [premise.id], frameSessionId: session.id,
    });
    expect(gated.statusCode, gated.body).toBe(422);
    expect(gated.body).toContain(premise.id);
  });

  // ADR-0016: naming the members is the promotion to the review queue, so the
  // refusal must hand an agent the disposition call as data — not as prose it
  // has to parse, and not as `correct_field`, which no field edit can satisfy.
  it("instructs the agent to dispose the named claims in the acting session", async () => {
    const { post, problem, claim, session } = await ctx("remediation");
    const goal = await claim("goal");
    const premise = await claim("unreviewed premise");

    const gated = await post("/justification-sets", {
      problemId: problem.id, claimId: goal.id, members: [premise.id], frameSessionId: session.id,
    });

    const body = gated.json();
    expect(body.law).toBe("VISION:methodic-doubt");
    expect(body.violations[0].rule).toBe("use-forces-disposition");
    expect(body.remediation).toEqual({
      action: "dispose_claim",
      claimIds: [premise.id],
      frameSessionId: session.id,
      disposition: "accepted",
    });
  });

  it("after accepting the members in that session, the same write succeeds — and the session is RECORDED", async () => {
    const { post, get, problem, claim, session } = await ctx("accept");
    const goal = await claim("goal");
    const premise = await claim("reviewed premise");
    await post("/session-assessments", { frameSessionId: session.id, claimId: premise.id, disposition: "accepted" });
    const ok = await post("/justification-sets", {
      problemId: problem.id, claimId: goal.id, members: [premise.id], frameSessionId: session.id,
    });
    expect(ok.statusCode, ok.body).toBe(201);
    const fetched = (await get(`/justification-sets/${ok.json().id}`)).json();
    // ADR-0021: was transient and dropped, so the ledger could not say which
    // session had leaned on this premise. It is now part of the record.
    expect(fetched.frameSessionId).toBe(session.id);
  });

  it("a contested member is quarantined — building on it is refused too", async () => {
    const { post, problem, claim, session } = await ctx("contested");
    const goal = await claim("goal");
    const premise = await claim("contested premise");
    await post("/session-assessments", { frameSessionId: session.id, claimId: premise.id, disposition: "contested", rationale: "reopen" });
    const gated = await post("/justification-sets", {
      problemId: problem.id, claimId: goal.id, members: [premise.id], frameSessionId: session.id,
    });
    expect(gated.statusCode, gated.body).toBe(422);
  });

  // ADR-0021 (S4) INVERTS the former "legacy behavior" assertion. A session-less
  // premise-bearing write used to succeed; that was the hole — one agent
  // omitting an optional field lifted "use forces disposition" for every other
  // agent on the ledger, because the premise it leaned on was disposed by nobody.
  it("without a declared session the write is REFUSED — the rule is no longer opt-in", async () => {
    const { post, problem, claim } = await ctx("ungated");
    const goal = await claim("goal");
    const premise = await claim("premise");

    const res = await post("/justification-sets", {
      problemId: problem.id, claimId: goal.id, members: [premise.id],
    });

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.law).toBe("VISION:methodic-doubt");
    expect(body.violations[0].rule).toBe("session-required");
    expect(body.violations[0].path).toBe("/frameSessionId");
    expect(body.remediation.action).toBe("dispose_claim");
  });
});
