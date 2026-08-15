// Batch B — the FRAME laws refuse writes at the route boundary; this pins what
// the AGENT receives when they do.
//
// frame-vocabulary §12 already promises `law` ("the FRAME invariant violated ...
// so the agent knows which rule it broke") and a `rule` per violation. Both were
// documented and unpopulated: every FRAME gate shipped `law: null` and
// `rule: "domain-rule"`, naming its law only in English prose inside `detail` —
// the one field §12 forbids an agent from parsing for control flow.
//
// ADR-0003 fixes the transition refusal at 422/ER:VAL, so this does NOT move the
// status or the error class. It fills the machine fields inside that contract.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { premiseSession } from "../_helpers/premiseSession.js";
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
  const headers = { "x-tenant": "tenant-A", authorization: "Bearer " + jwt };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const problem = (await post("/problems", { title: `frame-law ${sub}`, domain: "d", target: "t" })).json();
  const claim = async (statement: string) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: "agent-1",
        statement,
        domainContext: "dc",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
        qualityStatus: "CNJ",
      })
    ).json();
  // ADR-0021: depends_on is premise-bearing. The subject here is the DAG law,
  // so the session gate is satisfied rather than exercised.
  const premises = premiseSession(post, problem.id, "agent-1");
  return { post, patch, problem, claim, premises };
}

describe("B4 — acyclic claim DAG (C5) refuses with its law, not with a field hint", () => {
  it("names C5, identifies the rule, and does not tell the agent to correct a field", async () => {
    const { post, problem, claim } = await ctx("law-dag");
    const a = await claim("A implies B.");
    const b = await claim("B implies A.");

    expect((await post("/claim-relationships", {
      problemId: problem.id,
      fromClaimId: a.id,
      toClaimId: b.id,
      type: "implies",
    })).statusCode).toBe(201);

    const cycle = await post("/claim-relationships", {
      problemId: problem.id,
      fromClaimId: b.id,
      toClaimId: a.id,
      type: "implies",
    });

    expect(cycle.statusCode, cycle.body).toBe(422);
    const body = cycle.json();
    expect(body.code).toBe("ER:VAL");
    expect(body.law).toBe("C5");
    expect(body.violations[0].rule).toBe("claim-dag-acyclic");
    expect(body.violations[0].path).toBe("/claimRelationships");
    // There is no value to "correct": the edge itself cannot exist.
    expect(body.remediation).toEqual({ action: "abandon" });
  });

  it("reports the offending cycle path as data, not only as prose", async () => {
    const { post, problem, claim, premises } = await ctx("law-dag-path");
    const a = await claim("P depends on Q.");
    const b = await claim("Q depends on P.");
    const frameSessionId = await premises.accept(a.id, b.id);
    await post("/claim-relationships", {
      problemId: problem.id,
      fromClaimId: a.id,
      toClaimId: b.id,
      type: "depends_on",
      frameSessionId,
    });

    const cycle = await post("/claim-relationships", {
      problemId: problem.id,
      fromClaimId: b.id,
      toClaimId: a.id,
      type: "depends_on",
      frameSessionId,
    });

    const violation = cycle.json().violations[0];
    expect(String(violation.value)).toContain(a.id);
    expect(String(violation.value)).toContain(b.id);
  });
});

describe("B3 — a refused transition hands the agent its legal next states", () => {
  async function verifiedClaim(sub: string) {
    const c = await ctx(sub);
    const claim = await c.claim("Claim verified in-session.");
    expect((await c.post("/evidence", {
      problemId: c.problem.id,
      claimId: claim.id,
      supports: true,
      kind: "derivation",
      evidenceType: "E:PRF",
      addedByAgentId: "agent-1",
      addedAt: iso,
      note: "in-session proof",
    })).statusCode).toBe(201);
    expect((await c.post("/verifications", {
      claimId: claim.id,
      verifiedByAgentId: "agent-1",
      verifiedAt: iso,
      verificationMethod: "CAS check",
      result: true,
      confidenceFromVerification: "verified",
    })).statusCode).toBe(201);
    expect((await c.patch(`/claims/${claim.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" })).statusCode).toBe(200);
    return { ...c, claimId: claim.id };
  }

  it("carries the ADR-0003 law and the allowed target states on a VRF demotion", async () => {
    const { patch, claimId } = await verifiedClaim("law-transition");

    const res = await patch(`/claims/${claimId}`, { qualityStatus: "ASR", changedByAgentId: "agent-1" });

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    // ADR-0003 records 422/ER:VAL for this refusal — unchanged.
    expect(body.code).toBe("ER:VAL");
    expect(body.law).toBe("ADR-0003:claim-transition-matrix");

    const violation = body.violations[0];
    expect(violation.rule).toBe("claim-transition-matrix");
    expect(violation.path).toBe("/qualityStatus");
    expect(violation.value).toBe("ASR");
    expect(violation.allowed).toEqual(["VRF", "RFT"]);
  });

  it("still accepts a legal transition (the gate did not become over-strict)", async () => {
    const { patch, claimId } = await verifiedClaim("law-transition-ok");

    const res = await patch(`/claims/${claimId}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" });

    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("B1/B2 — state legality reports its law and a stable rule id", () => {
  it("refuses an illegal state with a machine-identifiable rule", async () => {
    const { post, problem } = await ctx("law-state");

    const res = await post("/claims", {
      problemId: problem.id,
      agentId: "agent-1",
      statement: "UNK may only sit on the active phase.",
      domainContext: "dc",
      kind: "empirical",
      falsifier: "a counterexample would refute this",
      qualityStatus: "UNK",
      lifecyclePhase: "CTD",
    });

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.law).toBe("ADR-0003:claim-state-legality");
    expect(body.violations[0].rule).toBe("claim-state-legality");
  });
});

describe("B2 — no FRAME refusal ships the placeholder rule id", () => {
  it("never returns rule 'domain-rule' from a claim-path gate", async () => {
    const { post, problem, claim } = await ctx("law-no-placeholder");
    const a = await claim("X implies Y.");
    const b = await claim("Y implies X.");
    await post("/claim-relationships", { problemId: problem.id, fromClaimId: a.id, toClaimId: b.id, type: "implies" });

    const cycle = await post("/claim-relationships", {
      problemId: problem.id,
      fromClaimId: b.id,
      toClaimId: a.id,
      type: "implies",
    });

    for (const violation of cycle.json().violations) {
      expect(violation.rule).not.toBe("domain-rule");
    }
  });
});
