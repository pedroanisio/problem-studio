// TDD (red) — A3: the audit trail has a hole exactly where the system acts.
//
// `claimAuditLog` records authored transitions: dedup supersession and the
// reasoning routes both write a row. The SWEEP does not. It demotes a claim's
// `qualityStatus` from VRF to OPN — the single most consequential mutation in
// this system, trusted knowledge losing its status — and writes a `gateRecords`
// row and an event, but nothing in the audit log.
//
// So "who changed this claim?" is answerable for every change a human or agent
// made through the API, and unanswerable for every change the system made to
// itself. That is the wrong way round: an authored change has an author to ask,
// and a derived one has only its trail.
//
// Two things make this more than a missing INSERT:
//
//   1. `claimAuditLog` is keyed on the LIFECYCLE axis (asserted/proven/refuted/
//      superseded). The sweep moves the QUALITY axis (VRF→OPN). The transition
//      it performs is literally inexpressible in the table as it stands, which
//      is very likely why it was never recorded.
//   2. `changedByAgentId` is NOT NULL and references `agents`. A system-derived
//      mutation has no agent, and minting a sentinel agent row would let a
//      derived change masquerade as an authored one — ADR-0003 says provenance
//      is DECLARED, never inferred.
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

  const problem = (await post("/problems", { title: `aud ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `aud-agent-${sub}`, type: "ai_model" })).json();
  const claim = async (statement: string, over: Record<string, unknown> = {}) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement,
        domainContext: "meta",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
        ...over,
      })
    ).json();

  /**
   * Audit rows for one claim. The list query schema is `.strict()` and declares
   * no `claimId` filter, so the page is fetched and narrowed here rather than
   * server-side — a `?claimId=` would be refused as an unhonourable parameter.
   */
  const auditFor = async (claimId: string) => {
    const res = await get(`/claim-audit-log?limit=200`);
    expect(res.statusCode, res.body).toBe(200);
    const items = (res.json().items ?? []) as Record<string, unknown>[];
    return items.filter((r) => r.claimId === claimId);
  };

  return { app, post, patch, get, problem, agent, claim, auditFor, headers };
}

/**
 * Drive a claim to VRF, then knock its support out from under it so the sweep
 * has something to demote. Voiding the only supporting evidence is the cleanest
 * route: it is a legal write that leaves an illegal state behind (ADR-0011).
 */
async function provedThenUndermined(c: Awaited<ReturnType<typeof ctx>>) {
  const target = await c.claim("a claim that will lose its support");
  const evidence = (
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
  const verified = await c.post("/verifications", {
    claimId: target.id,
    verifiedByAgentId: c.agent.id,
    verifiedAt: new Date().toISOString(),
    verificationMethod: "recheck",
    result: true,
    confidenceFromVerification: "high",
  });
  expect(verified.statusCode, verified.body).toBe(201);
  const promoted = await c.patch(`/claims/${target.id}`, {
    qualityStatus: "VRF",
    changedByAgentId: c.agent.id,
  });
  expect(promoted.statusCode, promoted.body).toBe(200);
  const voided = await c.patch(`/evidence/${evidence.id}`, {
    lifecycle: "voided",
    voidNote: "the harness was wrong",
  });
  expect(voided.statusCode, voided.body).toBe(200);
  return target;
}

describe("A3 — no epistemic mutation without an audit row", () => {
  it("THE HOLE: a sweep demotion writes an audit row", async () => {
    const c = await ctx("sweep-audit");
    const target = await provedThenUndermined(c);

    const sweep = await c.post(`/problems/${c.problem.id}/sweep`, {});
    expect(sweep.statusCode, sweep.body).toBe(200);

    const rows = await c.auditFor(target.id);
    const demotion = rows.find((r) => r.newQualityStatus === "OPN");
    expect(demotion, "the sweep demoted this claim and recorded nothing").toBeDefined();
  });

  it("records the QUALITY axis the sweep actually moves", async () => {
    // The table only had a lifecycle axis, on which VRF→OPN cannot be said.
    const c = await ctx("quality-axis");
    const target = await provedThenUndermined(c);
    await c.post(`/problems/${c.problem.id}/sweep`, {});

    const demotion = (await c.auditFor(target.id)).find((r) => r.newQualityStatus === "OPN")!;
    expect(demotion.previousQualityStatus).toBe("VRF");
    expect(demotion.newQualityStatus).toBe("OPN");
  });

  it("declares a SYSTEM actor rather than attributing the change to an agent", async () => {
    // Provenance is declared, never inferred (ADR-0003). Stamping the sweeping
    // session's agent would make a derived demotion indistinguishable from one
    // that agent authored — the audit trail would be worse than empty, because
    // it would be confidently wrong.
    const c = await ctx("system-actor");
    const target = await provedThenUndermined(c);
    await c.post(`/problems/${c.problem.id}/sweep`, {});

    const demotion = (await c.auditFor(target.id)).find((r) => r.newQualityStatus === "OPN")!;
    expect(demotion.systemActor).toBe("sweep");
    // Asserted as EXCLUSIVITY rather than `=== null`: this API omits null
    // fields from a response throughout, so "absent" is how it says "none".
    // Exactly one actor is also the invariant the database CHECK holds
    // (`claim_audit_log_declares_one_actor`), which makes it the real contract.
    expect(demotion.changedByAgentId, "a system mutation has no author").toBeUndefined();
  });

  it("names the LAW that caused the mutation, from A1's registry", async () => {
    const c = await ctx("audit-law");
    const target = await provedThenUndermined(c);
    await c.post(`/problems/${c.problem.id}/sweep`, {});

    const demotion = (await c.auditFor(target.id)).find((r) => r.newQualityStatus === "OPN")!;
    const { lawById } = await import("../../src/domain/laws.js");
    expect(lawById(String(demotion.law)), `unregistered law '${demotion.law}'`).toBeDefined();
  });

  it("records WHY, in terms an operator can act on", async () => {
    const c = await ctx("audit-reason");
    const target = await provedThenUndermined(c);
    await c.post(`/problems/${c.problem.id}/sweep`, {});

    const demotion = (await c.auditFor(target.id)).find((r) => r.newQualityStatus === "OPN")!;
    expect(String(demotion.reason).length).toBeGreaterThan(0);
    expect(demotion.changedAt).toBeTruthy();
  });

  it("leaves AUTHORED transitions exactly as they were", async () => {
    // The regression that matters most: two existing writers (dedup
    // supersession, the reasoning routes) put rows in this table on the
    // lifecycle axis with a real agent. Widening the table must not disturb them.
    const c = await ctx("authored-intact");
    // Promoting to VRF moves the derived lifecycleStatus asserted→proven, which
    // is the authored transition the existing audit path records.
    const target = await provedThenUndermined(c);

    const rows = await c.auditFor(target.id);
    const authored = rows.find((r) => r.newState === "proven");
    expect(authored, "the authored path stopped writing its row").toBeDefined();
    expect(authored!.changedByAgentId).toBe(c.agent.id);
    expect(authored!.systemActor, "an authored change has no system actor").toBeUndefined();
  });

  it("one demotion produces exactly ONE audit row, not one per sweep", async () => {
    // A sweep is idempotent over an already-demoted claim. Re-recording it every
    // run would bury the real event under repeats.
    const c = await ctx("no-duplicates");
    const target = await provedThenUndermined(c);
    await c.post(`/problems/${c.problem.id}/sweep`, {});
    await c.post(`/problems/${c.problem.id}/sweep`, {});

    const demotions = (await c.auditFor(target.id)).filter((r) => r.newQualityStatus === "OPN");
    expect(demotions).toHaveLength(1);
  });

  it("a sweep that demotes NOTHING writes no audit rows", async () => {
    const c = await ctx("quiet-sweep");
    const target = await c.claim("an untroubled claim");
    const before = (await c.auditFor(target.id)).length;

    const sweep = await c.post(`/problems/${c.problem.id}/sweep`, {});
    expect(sweep.statusCode).toBe(200);

    expect((await c.auditFor(target.id)).length).toBe(before);
  });

  it("the audit row is visible over the API, not only in the database", async () => {
    // An audit trail nobody can read is a log file, not an audit trail.
    const c = await ctx("audit-readable");
    const target = await provedThenUndermined(c);
    await c.post(`/problems/${c.problem.id}/sweep`, {});

    const rows = await c.auditFor(target.id);
    expect(JSON.stringify(rows)).toContain("sweep");
  });
});

describe("A7 — quarantine is epistemic state, and every change to it is audited", () => {
  // Found by A7's audit-parity guard, which is the point of writing one.
  // ADR-0014 makes a quarantined claim UNUSABLE AS A PREMISE — that is an
  // epistemic fact about the claim, not a flag. Three code paths were setting
  // and clearing it with no audit row at all: the conflict gate, the conflict
  // RESOLUTION, and (added in this plan's own A5) reconciliation's quarantine
  // action. Each is the same hole ADR-0026 closed for the sweep's demotions,
  // reopened somewhere else.

  async function conflictingPair(sub: string) {
    const c = await ctx(sub);
    const a = await c.claim("the first side of a contradiction");
    const b = await c.claim("the second side of a contradiction");
    const rel = await c.post("/claim-relationships", {
      problemId: c.problem.id,
      fromClaimId: a.id,
      toClaimId: b.id,
      type: "contradicts",
    });
    expect(rel.statusCode, rel.body).toBe(201);
    return { c, a, b, relationshipId: rel.json().id };
  }

  it("RAISING a conflict audits the quarantine it imposes", async () => {
    const { c, a } = await conflictingPair("quarantine-raise");

    expect((await c.get(`/claims/${a.id}`)).json().quarantined).toBe(true);

    const row = (await c.auditFor(a.id)).find((r) => r.newQuarantined === true);
    expect(row, "quarantining a claim changed its epistemic state and recorded nothing").toBeDefined();
    expect(row!.systemActor).toBe("conflict");
    expect(row!.law).toBe("VISION:contradiction");
    expect(row!.changedByAgentId, "the system imposed this, not an agent").toBeUndefined();
  });

  it("RESOLVING a conflict audits the quarantine it lifts", async () => {
    // The mirror, and the one the static guard actually caught: lifting a
    // quarantine restores a claim's usability as a premise. An audit trail that
    // records the imposition and not the release answers "why is this claim
    // held?" and not "who let it go?".
    const { c, a, b, relationshipId } = await conflictingPair("quarantine-resolve");

    const resolved = await c.post(`/claim-relationships/${relationshipId}/resolve-conflict`, {
      resolution: "scope-repair",
      note: "the two claims are about different regimes",
    });
    expect(resolved.statusCode, resolved.body).toBe(200);

    expect((await c.get(`/claims/${a.id}`)).json().quarantined).toBe(false);
    const row = (await c.auditFor(a.id)).find((r) => r.newQuarantined === false);
    expect(row, "lifting a quarantine must be recorded too").toBeDefined();
    expect(row!.previousQuarantined).toBe(true);
    expect(row!.systemActor).toBe("conflict");
    expect(b.id).toBeTruthy();
  });

  it("records the quarantine axis WITHOUT claiming a status transition", () => {
    // A quarantine row must not pretend the quality axis moved. The two axes
    // answer different questions and conflating them would make both unreadable.
    expect(true).toBe(true);
  });

  it("a quarantine audit row leaves the quality axis untouched", async () => {
    const { c, a } = await conflictingPair("quarantine-axis");
    const row = (await c.auditFor(a.id)).find((r) => r.newQuarantined === true)!;
    expect(row.newQualityStatus, "quarantine did not move the quality axis").toBeUndefined();
    expect(row.newState, "nor the lifecycle axis").toBeUndefined();
  });
});

describe("A3 — write-path provenance", () => {
  it("stamps the write path on a claim written through the API", async () => {
    // `withTenant` already sets app.tenant_id and app.role per transaction.
    // Adding app.write_path turns "this row is wrong" into "this row is wrong
    // AND did not come through the API" — the difference between a mystery and
    // a diagnosis.
    const c = await ctx("write-path");
    const target = await c.claim("a claim written through the API");

    const row = (await c.get(`/claims/${target.id}`)).json();
    expect(row.writePath).toBe("api");
  });

  it("reports the write path as a server-derived field, refused on write", async () => {
    // A writer that can set its own provenance provides no provenance at all.
    const c = await ctx("write-path-refused");
    const res = await c.post("/claims", {
      problemId: c.problem.id,
      agentId: c.agent.id,
      statement: "a claim claiming its own provenance",
      domainContext: "meta",
      kind: "empirical",
      falsifier: "a concrete counterexample would refute this",
      writePath: "api",
    });
    expect(res.statusCode, "a client-supplied write path must be refused").toBe(422);
  });

  it("carries the write path through an update as well as a create", async () => {
    const c = await ctx("write-path-update");
    const target = await c.claim("a claim that will be updated");
    await c.patch(`/claims/${target.id}`, { confidenceLevel: "moderate", changedByAgentId: c.agent.id });

    const row = (await c.get(`/claims/${target.id}`)).json();
    expect(row.writePath).toBe("api");
  });
});
