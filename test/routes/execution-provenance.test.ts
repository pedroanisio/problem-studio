// TDD (red) — the evidence→execution link, and the verifier's canary battery.
//
// FRAME-VISION promises to preserve "the PATH that produced the conclusion" and
// enumerates "every execution". Today the path has both endpoints and no middle:
// `trial_artifacts.trialId` binds an execution to its outputs, claims bind to
// evidence, and evidence binds to NOTHING that ran.
//
// Both additions here REPORT and never gate. That is deliberate and it is the
// vision's own discipline — "the discipline distinguishes what it can make
// unrepresentable from what it can only make reviewable." Back-dated evidence,
// cited sources and hand derivations legitimately have no execution; a gate
// would refuse them. A lint makes the ratio visible and lets a reader judge.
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

  const problem = (await post("/problems", { title: `xp ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `xp-agent-${sub}`, type: "ai_model" })).json();
  const claim = (
    await post("/claims", {
      problemId: problem.id,
      agentId: agent.id,
      statement: `a claim needing support ${sub}`,
      domainContext: "meta",
      kind: "empirical",
      falsifier: "a concrete counterexample would refute this",
    })
  ).json();

  const trial = async (over: Record<string, unknown> = {}) => {
    const res = await post("/trials", {
      problemId: problem.id,
      agentId: agent.id,
      timestamp: new Date().toISOString(),
      strategy: { type: "ST:SEA", description: "an exhaustive search", basis: "SB:HEU", novelty: "NV:NEW" },
      execution: {
        stepsCompleted: 1,
        stepsTotal: 1,
        haltedReason: "HR:CMP",
        steps: [{ index: 0, action: "enumerate", status: "DRV", evidence: "E:CMP" }],
      },
      outcome: "TO:PAR",
      ...over,
    });
    return { res, body: res.statusCode === 201 ? res.json() : null };
  };

  const evidence = async (over: Record<string, unknown> = {}) =>
    post("/evidence", {
      problemId: problem.id,
      claimId: claim.id,
      evidenceType: "E:CMP",
      kind: "derivation",
      strength: "checked",
      supports: true,
      addedByAgentId: agent.id,
      addedAt: new Date().toISOString(),
      note: "a computation",
      ...over,
    });

  const sweep = async () => (await post(`/problems/${problem.id}/sweep`, {})).json();

  return { app, post, patch, get, problem, agent, claim, trial, evidence, sweep, headers };
}

describe("evidence names the execution that produced it", () => {
  it("accepts a trialId on evidence", async () => {
    const c = await ctx("accepts");
    const { body: t } = await c.trial();
    const res = await c.evidence({ trialId: t!.id });

    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().trialId).toBe(t!.id);
  });

  it("keeps it OPTIONAL — a hand derivation or a citation has no execution", async () => {
    // The reason this is a link and not a requirement. FRAME-VISION admits
    // `witnessed` (a derivation checkable line by line) and `cited` evidence,
    // neither of which runs anything.
    const c = await ctx("optional");
    expect((await c.evidence({ evidenceType: "E:PRF", note: "a hand proof" })).statusCode).toBe(201);
  });

  it("REFUSES a trialId that does not resolve", async () => {
    // STRICT, like every other real reference on evidence: naming an execution
    // that does not exist is worse than naming none, because it reads as
    // provenance.
    const c = await ctx("dangling");
    const res = await c.evidence({ trialId: "no-such-trial" });
    expect(res.statusCode, res.body).toBe(422);
    expect(JSON.stringify(res.json())).toContain("reference");
  });

  it("REFUSES a trial belonging to another problem", async () => {
    // Evidence for problem P may not cite an execution from problem Q. Without
    // the scope check the link would be worse than nothing: it would assert a
    // provenance that points somewhere else entirely.
    const a = await ctx("scope-a");
    const b = await ctx("scope-b");
    const { body: foreign } = await b.trial();

    const res = await a.evidence({ trialId: foreign!.id });

    expect(res.statusCode, res.body).toBe(422);
  });

  // ON DELETE SET NULL is a foreign-key guarantee and the pg-mem harness states
  // plainly that it does not model one ("FK/CHECK constraints are intentionally
  // NOT modeled"). Proving it here would prove nothing, so it lives in
  // test/integration/execution-provenance.postgres.test.ts against real Postgres.
});

describe("the sweep reports evidence with no execution behind it", () => {
  it("names an E:CMP row that cites no trial", async () => {
    const c = await ctx("lint-unlinked");
    const ev = (await c.evidence({ evidenceType: "E:CMP" })).json();

    const report = await c.sweep();

    expect(report.unlinkedExecutionEvidence, "the lint must exist").toBeDefined();
    expect(report.unlinkedExecutionEvidence).toContain(ev.id);
  });

  it("says nothing once the evidence names its trial", async () => {
    const c = await ctx("lint-linked");
    const { body: t } = await c.trial();
    const ev = (await c.evidence({ trialId: t!.id })).json();

    expect((await c.sweep()).unlinkedExecutionEvidence).not.toContain(ev.id);
  });

  it("says nothing about a hand proof or a citation", async () => {
    const c = await ctx("lint-quiet");
    const proof = (await c.evidence({ evidenceType: "E:PRF", note: "read line by line" })).json();

    expect((await c.sweep()).unlinkedExecutionEvidence).not.toContain(proof.id);
  });

  it("REPORTS ONLY — the claim is not demoted and the evidence is not voided", async () => {
    // The whole design decision. Gating this would refuse legitimate work
    // (back-dated evidence, imports, citations) and the vision's rule is to lint
    // what it cannot make unrepresentable.
    const c = await ctx("lint-inert");
    const ev = (await c.evidence({ evidenceType: "E:CMP" })).json();

    await c.sweep();

    expect((await c.get(`/evidence/${ev.id}`)).json().lifecycle ?? "valid").toBe("valid");
    expect((await c.get(`/claims/${c.claim.id}`)).json().qualityStatus).not.toBe("OPN");
  });
});

describe("a trial records the canary battery that validated its verifier", () => {
  it("accepts a battery in both directions", async () => {
    // FRAME-VISION §Verifiers are claims too: "canaries in both directions —
    // accept known-good inputs, reject known-bad ones".
    const c = await ctx("canary-accept");
    const { res, body } = await c.trial({
      canaries: [
        { name: "accepts the known-good instance", direction: "accept", passed: true },
        { name: "rejects the classic wrong answer", direction: "reject", passed: true },
      ],
    });

    expect(res.statusCode, res.body).toBe(201);
    expect(body!.canaries).toHaveLength(2);
  });

  it("keeps it optional, so existing trials remain writable", async () => {
    const c = await ctx("canary-optional");
    expect((await c.trial()).res.statusCode).toBe(201);
  });

  it("REFUSES a canary with an unknown direction", async () => {
    // The field is jsonb; without a schema it would accept anything and the
    // lint would be reading noise.
    const c = await ctx("canary-bad-dir");
    const { res } = await c.trial({ canaries: [{ name: "x", direction: "sideways", passed: true }] });
    expect(res.statusCode, res.body).toBe(422);
  });

  it("REFUSES a canary missing its outcome", async () => {
    const c = await ctx("canary-no-passed");
    const { res } = await c.trial({ canaries: [{ name: "x", direction: "accept" }] });
    expect(res.statusCode).toBe(422);
  });
});

describe("the sweep reports verifiers whose battery is absent, one-way, or failing", () => {
  it("names a trial that carries no battery at all", async () => {
    const c = await ctx("canary-lint-absent");
    const { body: t } = await c.trial();

    const report = await c.sweep();

    expect(report.canaryBatteries, "the lint must exist").toBeDefined();
    expect(report.canaryBatteries.absent).toContain(t!.id);
  });

  it("names a ONE-DIRECTIONAL battery — accepting known-good proves only half", async () => {
    const c = await ctx("canary-lint-oneway");
    const { body: t } = await c.trial({
      canaries: [{ name: "accepts known-good", direction: "accept", passed: true }],
    });

    expect((await c.sweep()).canaryBatteries.incomplete).toContain(t!.id);
  });

  it("names a battery with a FAILING canary", async () => {
    const c = await ctx("canary-lint-failing");
    const { body: t } = await c.trial({
      canaries: [
        { name: "accepts known-good", direction: "accept", passed: true },
        { name: "rejects known-bad", direction: "reject", passed: false },
      ],
    });

    expect((await c.sweep()).canaryBatteries.failing).toContain(t!.id);
  });

  it("says nothing about a complete, passing, two-way battery", async () => {
    const c = await ctx("canary-lint-clean");
    const { body: t } = await c.trial({
      canaries: [
        { name: "accepts known-good", direction: "accept", passed: true },
        { name: "rejects known-bad", direction: "reject", passed: true },
      ],
    });

    const lint = (await c.sweep()).canaryBatteries;
    expect([...lint.absent, ...lint.incomplete, ...lint.failing]).not.toContain(t!.id);
  });

  it("REPORTS ONLY — a failing battery does not demote the claims it supported", async () => {
    // The vision says a verifier without a battery is itself an `open` claim and
    // "everything it proves inherits that". Implementing that INHERITANCE is a
    // gate, and a gate needs the data to exist first — otherwise every trial
    // ever recorded becomes retroactively unsupported on the day it ships.
    // Record now; decide the gate once real runs populate the field.
    const c = await ctx("canary-lint-inert");
    const { body: t } = await c.trial({
      canaries: [{ name: "rejects known-bad", direction: "reject", passed: false }],
    });
    await c.evidence({ trialId: t!.id });

    await c.sweep();

    expect((await c.get(`/claims/${c.claim.id}`)).json().qualityStatus).not.toBe("OPN");
  });
});
