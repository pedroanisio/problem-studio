// TDD (red) — A5: the derivation has no way to run.
//
// A4 built `deriveConformance` as a pure function and left it there. Nothing
// calls it against a live problem, nothing records what it finds, and nothing
// acts. A detector nobody runs is a detector that does not exist.
//
// Three things this has to get right, and each is a way the step could be
// theatre instead of machinery:
//
//   1. **A finding must persist.** A run that returns divergences in a response
//      body and forgets them cannot answer "how long has this been wrong?" —
//      which is the only question that distinguishes a fresh bug from rot.
//
//   2. **Report-only must be the DEFAULT, and enforcement must not be a client's
//      decision.** The derivation acts on epistemic state; a false positive
//      demotes real knowledge. Decision I1 says report-only ships first.
//      Critically, asking for enforcement when the server has not enabled it
//      must be REFUSED — silently downgrading to report-only would return a
//      "clean" run that never enforced anything, which is precisely the lie
//      this plan exists to remove.
//
//   3. **Not every divergence names a claim to punish.** A cycle implicates
//      every member equally; picking one to demote is arbitrary and demoting
//      all of them could empty a problem over one bad edge.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { premiseSession } from "../_helpers/premiseSession.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { metrics } from "../../src/generated/middleware/observability.js";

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

  const problem = (await post("/problems", { title: `rec ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `rec-agent-${sub}`, type: "ai_model" })).json();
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

  const reconcile = (body: unknown = {}) => post(`/problems/${problem.id}/reconcile`, body);
  const findings = async () => (await get(`/problems/${problem.id}/conformance-findings`)).json();
  const claimOf = async (id: string) => (await get(`/claims/${id}`)).json();
  const auditFor = async (claimId: string) => {
    const items = ((await get(`/claim-audit-log?limit=200`)).json().items ?? []) as Record<string, unknown>[];
    return items.filter((r) => r.claimId === claimId);
  };
  const premises = premiseSession(post, problem.id, agent.id);

  return { app, headers, post, patch, get, problem, agent, claim, reconcile, findings, claimOf, auditFor, premises };
}

/**
 * The divergence this system produces on its own: promote a claim to VRF, then
 * void its only supporting evidence WITHOUT sweeping. The ledger is now holding
 * a VRF claim whose entire support is voided — a legal sequence of writes
 * leaving an illegal state behind (ADR-0011).
 */
async function provedThenVoided(c: Awaited<ReturnType<typeof ctx>>, statement = "a claim that lost its support") {
  const target = await c.claim(statement);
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
  expect(
    (
      await c.post("/verifications", {
        claimId: target.id,
        verifiedByAgentId: c.agent.id,
        verifiedAt: new Date().toISOString(),
        verificationMethod: "recheck",
        result: true,
        confidenceFromVerification: "high",
      })
    ).statusCode,
  ).toBe(201);
  expect((await c.patch(`/claims/${target.id}`, { qualityStatus: "VRF", changedByAgentId: c.agent.id })).statusCode).toBe(200);
  expect((await c.patch(`/evidence/${ev.id}`, { lifecycle: "voided", voidNote: "the harness was wrong" })).statusCode).toBe(200);
  return target;
}

describe("A5 — the reconciliation run", () => {
  it("a clean problem reports nothing", async () => {
    // The false-positive guard. A run that flags a healthy ledger trains its
    // reader to ignore it, which is worse than not running.
    const c = await ctx("clean");
    await c.claim("an unremarkable claim");

    const res = await c.reconcile();

    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().findings).toEqual([]);
    expect(res.json().divergent).toBe(0);
    expect((await c.findings()).items).toEqual([]);
  });

  it("reports a divergence the system itself produced", async () => {
    const c = await ctx("reports");
    const target = await provedThenVoided(c);

    const body = (await c.reconcile()).json();

    const finding = body.findings.find((f: Record<string, unknown>) => f.affectedClaimId === target.id);
    expect(finding, "a VRF claim whose only support is voided must be reported").toBeDefined();
    expect(finding.law).toBe("ADR-0011:evidence-lifecycle");
    expect(finding.rule).toBe("evidence-void-terminal");
    expect(finding.observed).toBe("VRF");
  });

  it("PERSISTS the finding, so 'how long has this been wrong' is answerable", async () => {
    // A run that returns divergences in a response body and forgets them cannot
    // tell a fresh bug from rot.
    const c = await ctx("persists");
    const target = await provedThenVoided(c);
    await c.reconcile();

    const stored = (await c.findings()).items;
    const row = stored.find((f: Record<string, unknown>) => f.affectedClaimId === target.id);
    expect(row, "the finding must outlive the response").toBeDefined();
    expect(row.observedAt).toBeTruthy();
    expect(row.resolvedAt ?? null).toBeNull();
    expect(row.problemId).toBe(c.problem.id);
  });

  it("is REPORT-ONLY by default — nothing is mutated", async () => {
    // Decision I1. The derivation acts on epistemic state and a false positive
    // demotes real knowledge, so acting is opt-in, not the default.
    const c = await ctx("report-only");
    const target = await provedThenVoided(c);

    const body = (await c.reconcile()).json();

    expect(body.posture).toBe("report");
    expect(body.acted).toBe(0);
    expect((await c.claimOf(target.id)).qualityStatus, "report-only must not demote").toBe("VRF");
    expect((await c.auditFor(target.id)).some((r) => r.systemActor === "reconcile")).toBe(false);
  });

  it("REFUSES an enforce request the server has not enabled — never downgrades silently", async () => {
    // The failure this test exists to prevent: a caller asks for enforcement,
    // gets a 200 with `acted: 0`, and reasonably concludes the ledger was clean.
    // A refusal is the only honest answer.
    const c = await ctx("enforce-disabled");
    await provedThenVoided(c);

    const res = await c.reconcile({ posture: "enforce" });

    expect(res.statusCode, "asking for what the server cannot do is a refusal").toBe(422);
    expect(res.json().code).toBe("ER:VAL");
    expect(JSON.stringify(res.json())).toContain("RECONCILE_ENFORCE_ENABLED");
  });

  it("rejects a posture that is not report or enforce", async () => {
    const c = await ctx("bad-posture");
    expect((await c.reconcile({ posture: "delete-everything" })).statusCode).toBe(422);
  });

  it("does not duplicate an open finding across runs", async () => {
    // Reconciliation is meant to be run on a schedule (A10). Re-recording the
    // same open divergence every run would bury the event under repeats and make
    // "oldest open finding" meaningless.
    const c = await ctx("no-dupes");
    const target = await provedThenVoided(c);
    await c.reconcile();
    await c.reconcile();

    const rows = (await c.findings()).items.filter(
      (f: Record<string, unknown>) => f.affectedClaimId === target.id,
    );
    expect(rows).toHaveLength(1);
  });

  it("CLOSES a finding once the divergence is gone", async () => {
    // Otherwise the open-finding count only ever grows and stops meaning
    // anything. The sweep is what actually repairs this one.
    const c = await ctx("closes");
    const target = await provedThenVoided(c);
    await c.reconcile();
    expect((await c.findings()).items.filter((f: any) => f.resolvedAt == null)).toHaveLength(1);

    await c.post(`/problems/${c.problem.id}/sweep`, {});
    await c.reconcile();

    const rows = (await c.findings()).items.filter((f: any) => f.affectedClaimId === target.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].resolvedAt, "a repaired divergence must be closed, not deleted").toBeTruthy();
  });

  it("counts a reconciliation run on the enforcement metrics", async () => {
    // A2's counters make a refusal visible; a reconciliation ACTION is the same
    // kind of event and must be as visible.
    const c = await ctx("counted");
    await provedThenVoided(c);
    // Labelled by ACTION as well as law and rule: "how many divergences were
    // acted on versus merely reported" is the question an operator actually has,
    // and the label is bounded to three values.
    const counter = metrics.counter("frame_conformance_findings_total", "");
    const labels = { law: "evidence_lifecycle", rule: "evidence-void-terminal", action: "reported" };
    const before = counter.get(labels);

    await c.reconcile();

    expect(counter.get(labels)).toBe(before + 1);
  });

  it("filters findings by state", async () => {
    const c = await ctx("state-filter");
    await provedThenVoided(c);
    await c.reconcile();

    expect((await c.get(`/problems/${c.problem.id}/conformance-findings?state=open`)).json().items.length)
      .toBeGreaterThan(0);
    expect((await c.get(`/problems/${c.problem.id}/conformance-findings?state=resolved`)).json().items)
      .toEqual([]);

    await c.post(`/problems/${c.problem.id}/sweep`, {});
    await c.reconcile();

    expect((await c.get(`/problems/${c.problem.id}/conformance-findings?state=open`)).json().items).toEqual([]);
    expect((await c.get(`/problems/${c.problem.id}/conformance-findings?state=resolved`)).json().items.length)
      .toBeGreaterThan(0);
  });

  it("rejects a state filter it cannot honour", async () => {
    // The list query schema is `.strict()`, like every other list in this API:
    // a parameter the handler would ignore is refused rather than silently
    // dropped, so a caller never believes it filtered when it did not.
    const c = await ctx("state-strict");
    expect((await c.get(`/problems/${c.problem.id}/conformance-findings?state=maybe`)).statusCode).toBe(422);
    expect((await c.get(`/problems/${c.problem.id}/conformance-findings?claimId=x`)).statusCode).toBe(422);
  });

  it("404s listing findings for an unknown problem", async () => {
    const c = await ctx("findings-404");
    expect((await c.get(`/problems/nope/conformance-findings`)).statusCode).toBe(404);
  });

  it("UPDATES an open finding's action when the posture changes, without reopening it", async () => {
    // A divergence first seen under report-only and then acted on must keep its
    // original observedAt — that age is the whole reason findings persist — while
    // its `action` moves from `reported` to what was actually done.
    const c = await ctx("action-changes");
    const target = await provedThenVoided(c);
    await c.reconcile();
    const first = (await c.findings()).items.find((f: any) => f.affectedClaimId === target.id);
    expect(first.action).toBe("reported");

    process.env.RECONCILE_ENFORCE_ENABLED = "true";
    try {
      await c.reconcile({ posture: "enforce" });
    } finally {
      delete process.env.RECONCILE_ENFORCE_ENABLED;
    }

    const after = (await c.findings()).items.filter((f: any) => f.affectedClaimId === target.id);
    expect(after, "the finding is updated, not duplicated").toHaveLength(1);
    expect(after[0].action).toBe("demoted");
    expect(after[0].observedAt, "age must survive the action changing").toBe(first.observedAt);
  });

  it("a depends_on edge WITH an accepted session produces no finding", async () => {
    // The ADR-0026 loader passes the edge's session column through explicitly,
    // so a legitimately-disposed edge must be silent — otherwise every lawful
    // premise in the ledger would be reported.
    const c = await ctx("edge-clean");
    const holder = await c.claim("a dependent claim");
    const premise = await c.claim("its premise");
    const sessionId = await c.premises.accept(premise.id);
    expect(
      (
        await c.post("/claim-relationships", {
          problemId: c.problem.id,
          fromClaimId: holder.id,
          toClaimId: premise.id,
          type: "depends_on",
          frameSessionId: sessionId,
        })
      ).statusCode,
    ).toBe(201);

    const body = (await c.reconcile()).json();

    expect(body.findings.filter((f: any) => f.law === "VISION:methodic-doubt")).toEqual([]);
  });

  it("a broken metrics backend cannot turn a run into a fault", async () => {
    // A2's discipline, applied to the derivation side: telemetry observes the
    // contract, it never shapes it.
    const c = await ctx("telemetry-safe");
    await provedThenVoided(c);
    const counter = metrics.counter("frame_conformance_findings_total", "");
    const saved = counter.inc.bind(counter);
    (counter as any).inc = () => {
      throw new Error("metrics backend exploded");
    };
    try {
      const res = await c.reconcile();
      expect(res.statusCode, "a broken counter must not change the response").toBe(200);
      expect(res.json().divergent).toBeGreaterThan(0);
    } finally {
      (counter as any).inc = saved;
    }
  });

  it("refuses to reconcile a problem in another tenant", async () => {
    const c = await ctx("tenant-a");
    const { app, signTestJwt } = await getRouteHarness();
    const otherJwt = await signTestJwt({ tenant_id: "other-tenant", role: "researcher", roles: ["researcher"], sub: "b" });
    const res = await app.inject({
      method: "POST",
      url: `/problems/${c.problem.id}/reconcile`,
      headers: { authorization: `Bearer ${otherJwt}` },
      payload: {},
    });
    expect([403, 404]).toContain(res.statusCode);
  });

  it("404s on an unknown problem", async () => {
    const c = await ctx("missing");
    expect((await c.post(`/problems/does-not-exist/reconcile`, {})).statusCode).toBe(404);
  });
});

describe("A5 — enforcement, when the operator has enabled it", () => {
  const enable = () => {
    process.env.RECONCILE_ENFORCE_ENABLED = "1";
  };
  const disable = () => {
    delete process.env.RECONCILE_ENFORCE_ENABLED;
  };

  it("demotes an unsupported claim to OPN — never to RFT", async () => {
    // "Unsupported is not false." A claim whose evidence was voided has lost its
    // standing, not acquired a refutation; writing RFT would assert something
    // the record does not support, which is the same defect in reverse.
    enable();
    try {
      const c = await ctx("enforce-demote");
      const target = await provedThenVoided(c);

      const body = (await c.reconcile({ posture: "enforce" })).json();

      expect(body.posture).toBe("enforce");
      expect(body.acted).toBeGreaterThan(0);
      expect((await c.claimOf(target.id)).qualityStatus).toBe("OPN");
    } finally {
      disable();
    }
  });

  it("AUDITS the demotion through the same helper the sweep uses", async () => {
    // A3 made the sweep's demotions auditable. A reconciliation demotion is the
    // same kind of act and must not reopen the hole A3 closed.
    enable();
    try {
      const c = await ctx("enforce-audit");
      const target = await provedThenVoided(c);
      await c.reconcile({ posture: "enforce" });

      const row = (await c.auditFor(target.id)).find((r) => r.systemActor === "reconcile");
      expect(row, "a reconciliation demotion must leave an audit row").toBeDefined();
      expect(row!.previousQualityStatus).toBe("VRF");
      expect(row!.newQualityStatus).toBe("OPN");
      expect(row!.law).toBe("ADR-0011:evidence-lifecycle");
      expect(row!.changedByAgentId, "the system has no author").toBeUndefined();
    } finally {
      disable();
    }
  });

  it("records the ACTION it took on the finding", async () => {
    enable();
    try {
      const c = await ctx("enforce-action");
      const target = await provedThenVoided(c);
      await c.reconcile({ posture: "enforce" });

      const row = (await c.findings()).items.find((f: any) => f.affectedClaimId === target.id);
      expect(row.action).toBe("demoted");
    } finally {
      disable();
    }
  });

  it("QUARANTINES rather than demotes when the defect is structural", async () => {
    // A claim whose premise nobody disposed is not itself unsupported — its
    // SUPPORT is inadmissible. Demoting it would assert something about the
    // claim the record does not say. Quarantine is ADR-0014's exact semantic:
    // unusable as a premise until resolved.
    enable();
    try {
      const c = await ctx("enforce-quarantine");
      const holder = await c.claim("a claim resting on an undisposed premise");
      const premise = await c.claim("the undisposed premise");
      // A justification set written with a session, then the disposition
      // withdrawn — leaving a set whose premise this session never accepted.
      const sessionId = await c.premises.accept(premise.id);
      expect(
        (
          await c.post("/justification-sets", {
            problemId: c.problem.id,
            claimId: holder.id,
            members: [premise.id],
            frameSessionId: sessionId,
          })
        ).statusCode,
      ).toBe(201);
      // Withdraw the disposition AFTER the set exists. The write gate cannot
      // stop this — it guards the set's creation, not the assessment's later
      // life — so the ledger ends up holding a set whose premise the acting
      // session no longer accepts. Exactly the drift a detector is for.
      const assessments = ((await c.get(`/session-assessments?limit=200`)).json().items ?? []) as any[];
      const row = assessments.find((a) => a.claimId === premise.id && a.frameSessionId === sessionId);
      expect(row, "the fixture must have an assessment to withdraw").toBeDefined();
      expect((await c.patch(`/session-assessments/${row.id}`, { disposition: "contested" })).statusCode).toBe(200);

      const body = (await c.reconcile({ posture: "enforce" })).json();

      const finding = body.findings.find((f: any) => f.law === "VISION:methodic-doubt");
      expect(finding, "an undisposed premise must be reported").toBeDefined();
      expect(finding.affectedClaimId).toBe(holder.id);
      expect(finding.action).toBe("quarantined");
      expect((await c.claimOf(holder.id)).quarantined).toBe(true);
      expect((await c.claimOf(holder.id)).qualityStatus, "quarantine is not a demotion").not.toBe("OPN");
    } finally {
      disable();
    }
  });

  it("is idempotent — a second enforcing run finds nothing left to do", async () => {
    enable();
    try {
      const c = await ctx("enforce-idempotent");
      await provedThenVoided(c);
      const first = (await c.reconcile({ posture: "enforce" })).json();
      expect(first.acted).toBeGreaterThan(0);

      const second = (await c.reconcile({ posture: "enforce" })).json();

      expect(second.acted, "acting twice on the same divergence is a bug").toBe(0);
    } finally {
      disable();
    }
  });
});
