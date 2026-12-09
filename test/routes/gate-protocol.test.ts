// Gap-closure (SURFACE_GAP_AUDIT §4.2): the Trial → GateRecord edge
// (gate_records.trialId) and the enforceable slice of the gate protocol —
// frame-method §3.1 scopes GT-3 to the V:SOL verdict ("GT-3 verification (for
// V:SOL)"), so V:SOL is unreachable without an auditable GT-3 gate record,
// on both the clause-driven recompute path and the direct PATCH path. Also
// covers the ProblemVerdictChanged outbox event (§4.4).
//
// ADR-0035 narrows "an auditable GT-3 gate record" to one that NAMES a trial of
// the problem whose canary battery passes in both directions, and makes a
// verdict-critical CS:SAT count only while its bound claim is established. A
// free-text GT-3 and a hand-flipped clause used to be enough for V:SOL.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { outboxEvents } from "../_helpers/outbox.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });
const iso = "2026-01-01T00:00:00.000Z";

beforeEach(() => __resetRateLimit());

const BOTH_WAYS = [
  { name: "accepts a known solution", direction: "accept", passed: true },
  { name: "rejects a known non-solution", direction: "reject", passed: true },
];

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = auth(jwt);
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `gate-protocol ${sub}`, domain: "d", target: "t" })).json();
  const agent = (await post("/agents", { name: `gate-agent-${sub}`, type: "ai_model" })).json();

  /** `null` records a trial with no battery at all. */
  const trial = async (canaries: unknown = BOTH_WAYS) => {
    const res = await post("/trials", {
      problemId: problem.id,
      agentId: agent.id,
      timestamp: iso,
      strategy: { type: "ST:CON", description: "construct the witness", basis: "SB:TXT", novelty: "NV:NEW" },
      execution: {
        stepsCompleted: 1,
        stepsTotal: 1,
        haltedReason: "HR:CMP",
        steps: [{ index: 0, action: "construct", status: "ASR", evidence: "E:CMP" }],
      },
      outcome: "TO:PAR",
      ...(canaries === null ? {} : { canaries }),
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  };
  const gate = (body: Record<string, unknown>) =>
    post("/gate-records", { problemId: problem.id, gate: "GT-3", tool: "TL:FV", query: "verify solution", result: "holds", ...body });
  /** A GT-3 that can carry V:SOL: it names a trial whose battery passes both ways. */
  const solutionGate = async () => {
    const created = await gate({ trialId: (await trial()).id });
    expect(created.statusCode, created.body).toBe(201);
    return created.json();
  };

  /** The claim a verdict-critical clause stands on, taken all the way to VRF. */
  const establishedClaim = async (statement = "the object exists for all n") => {
    const claim = (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement,
        domainContext: "d",
        kind: "empirical",
        falsifier: "an n for which no object exists",
      })
    ).json();
    await post("/evidence", {
      problemId: problem.id, claimId: claim.id, supports: true, kind: "derivation", evidenceType: "E:PRF",
      addedByAgentId: agent.id, addedAt: iso, note: "proof",
    });
    await post("/verifications", {
      claimId: claim.id, verifiedByAgentId: agent.id, verifiedAt: iso, verificationMethod: "kernel check",
      result: true, confidenceFromVerification: "verified",
    });
    const proved = await patch(`/claims/${claim.id}`, { qualityStatus: "VRF", changedByAgentId: agent.id });
    expect(proved.statusCode, proved.body).toBe(200);
    return claim as { id: string };
  };

  const satisfyClause = async (claimId?: string) => {
    const bound = claimId ?? (await establishedClaim()).id;
    const clause = (
      await post("/clauses", { problemId: problem.id, claimId: bound, type: "CL:UNV", statement: "the object exists for all n" })
    ).json();
    const update = await post("/clause-status-updates", { clauseId: clause.id, status: "CS:SAT", evidence: "E:PRF", at: iso });
    expect(update.statusCode, update.body).toBe(201);
    return clause;
  };
  const verdict = async () => (await get(`/problems/${problem.id}`)).json();
  return { app, post, patch, get, problem, agent, trial, gate, solutionGate, establishedClaim, satisfyClause, verdict };
}


describe("Trial → GateRecord edge", () => {
  it("accepts a gate record linked to an existing trial and round-trips trialId", async () => {
    const { get, trial, gate } = await ctx("trial-edge");
    const t = await trial();
    const created = await gate({ gate: "GT-2", tool: "TL:CAS", trialId: t.id });
    expect(created.statusCode, created.body).toBe(201);
    expect((await get(`/gate-records/${created.json().id}`)).json().trialId).toBe(t.id);
  });

  it("rejects a gate record naming a nonexistent trial", async () => {
    const { gate } = await ctx("trial-edge-missing");
    const created = await gate({ gate: "GT-2", tool: "TL:CAS", trialId: "trial-does-not-exist" });
    expect(created.statusCode).toBe(422);
  });
});

describe("GT-3 gates V:SOL (frame-method §3.1)", () => {
  it("clause satisfaction without GT-3 derives V:RUV, not V:SOL", async () => {
    const { satisfyClause, verdict } = await ctx("no-gt3");
    await satisfyClause();

    const row = await verdict();
    expect(row.problemVerdict).toBe("V:RUV");
    expect(row.verdictBasis).toMatch(/GT-3/);
  });

  it("clause satisfaction with a canaried GT-3 derives V:SOL and emits ProblemVerdictChanged", async () => {
    const { problem, solutionGate, satisfyClause, verdict } = await ctx("with-gt3");
    await solutionGate();
    await satisfyClause();

    const row = await verdict();
    expect(row.problemVerdict).toBe("V:SOL");
    expect(Number(row.verdictConfidence)).toBe(1);

    const events = await outboxEvents("ProblemVerdictChanged");
    const mine = events.filter((e) => (e.payload as any)?.problemId === problem.id);
    expect(mine.length).toBeGreaterThanOrEqual(1);
    expect(mine.at(-1)!.payload).toMatchObject({ problemId: problem.id, problemVerdict: "V:SOL" });
  });

  it("rejects a direct PATCH to V:SOL when no GT-3 gate record exists", async () => {
    const { patch, problem, satisfyClause } = await ctx("patch-no-gt3");
    await satisfyClause();

    const res = await patch(`/problems/${problem.id}`, { problemVerdict: "V:SOL" });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.body).toMatch(/GT-3/);
  });
});

describe("ADR-0035 — only a canaried trial's GT-3 record carries V:SOL", () => {
  it("a free-text GT-3 record naming no trial does not count", async () => {
    const { gate, satisfyClause, verdict } = await ctx("gt3-free-text");
    expect((await gate({})).statusCode).toBe(201);
    await satisfyClause();
    expect((await verdict()).problemVerdict).toBe("V:RUV");
  });

  it("a GT-3 naming a trial with a one-way or failing battery does not count", async () => {
    const { trial, gate, satisfyClause, verdict } = await ctx("gt3-thin-battery");
    await gate({ trialId: (await trial([BOTH_WAYS[0]])).id });
    await gate({ trialId: (await trial([BOTH_WAYS[0], { ...BOTH_WAYS[1], passed: false }])).id });
    await gate({ trialId: (await trial(null)).id });
    await satisfyClause();
    expect((await verdict()).problemVerdict).toBe("V:RUV");
  });

  it("the direct PATCH to V:SOL is refused on a free-text GT-3, and names the requirement", async () => {
    const { patch, problem, gate, satisfyClause } = await ctx("gt3-patch-free-text");
    await gate({});
    await satisfyClause();
    const res = await patch(`/problems/${problem.id}`, { problemVerdict: "V:SOL" });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().detail).toMatch(/canary battery/);
  });
});

describe("ADR-0035 — a verdict-critical CS:SAT stands on an established claim", () => {
  it("refuses CS:SAT on an unbound verdict-critical clause, naming the field to correct", async () => {
    const { post, problem } = await ctx("unbound-sat");
    const clause = (await post("/clauses", { problemId: problem.id, type: "CL:UNV", statement: "holds for all n" })).json();
    const res = await post("/clause-status-updates", { clauseId: clause.id, status: "CS:SAT", evidence: "E:PRF", at: iso });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({
      law: "FRAME:problem-verdict",
      violations: [expect.objectContaining({ rule: "clause-satisfaction-unbacked", path: "/claimId" })],
      remediation: { action: "correct_field" },
    });
  });

  it("refuses CS:SAT on a clause bound to an asserted claim, and says which evidence would establish it", async () => {
    const { post, problem, agent } = await ctx("unestablished-sat");
    const claim = (
      await post("/claims", {
        problemId: problem.id, agentId: agent.id, statement: "asserted only", domainContext: "d",
        kind: "empirical", falsifier: "a counterexample",
      })
    ).json();
    const clause = (
      await post("/clauses", { problemId: problem.id, claimId: claim.id, type: "CL:UNV", statement: "holds" })
    ).json();
    const res = await post("/clause-status-updates", { clauseId: clause.id, status: "CS:SAT", at: iso });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().remediation).toMatchObject({ action: "add_evidence", claimId: claim.id });
  });

  it("refuses creating a verdict-critical clause already CS:SAT on an unbound claim", async () => {
    const { post, problem } = await ctx("create-sat");
    const res = await post("/clauses", { problemId: problem.id, type: "CL:POST", statement: "holds", status: "CS:SAT" });
    expect(res.statusCode, res.body).toBe(422);
  });

  it("refuses a PATCH that unbinds a satisfied clause", async () => {
    const { patch, satisfyClause } = await ctx("unbind-patch");
    const clause = await satisfyClause();
    const res = await patch(`/clauses/${clause.id}`, { claimId: null });
    expect(res.statusCode, res.body).toBe(422);
  });

  it("a non-critical clause may still be CS:SAT without a claim — it does not reach the verdict", async () => {
    const { post, problem } = await ctx("non-critical");
    const clause = (await post("/clauses", { problemId: problem.id, type: "CL:PRE", statement: "precondition" })).json();
    const res = await post("/clause-status-updates", { clauseId: clause.id, status: "CS:SAT", at: iso });
    expect(res.statusCode, res.body).toBe(201);
  });

  it("superseding the bound claim takes V:SOL down to V:RUV without touching the clause", async () => {
    const { patch, agent, solutionGate, establishedClaim, satisfyClause, verdict, get } = await ctx("demote-claim");
    await solutionGate();
    const claim = await establishedClaim();
    const clause = await satisfyClause(claim.id);
    expect((await verdict()).problemVerdict).toBe("V:SOL");

    const sup = await patch(`/claims/${claim.id}`, { lifecyclePhase: "SUP", changedByAgentId: agent.id });
    expect(sup.statusCode, sup.body).toBe(200);

    const row = await verdict();
    expect(row.problemVerdict).toBe("V:RUV");
    expect(row.verdictBasis).toContain("not backed by an established claim");
    // The authored clause row is not rewritten; the derivation reads through it.
    expect((await get(`/clauses/${clause.id}`)).json().status).toBe("CS:SAT");
  });

  it("a claim PATCH that cannot move the verdict leaves the problem's version alone", async () => {
    const { post, patch, problem, agent, get } = await ctx("no-churn");
    const claim = (
      await post("/claims", {
        problemId: problem.id, agentId: agent.id, statement: "unrelated", domainContext: "d",
        kind: "empirical", falsifier: "a counterexample",
      })
    ).json();
    const before = (await get(`/problems/${problem.id}`)).json().version;
    await patch(`/claims/${claim.id}`, { qualityStatus: "CNJ", changedByAgentId: agent.id });
    expect((await get(`/problems/${problem.id}`)).json().version).toBe(before);
  });
});
