// Batch D at the route boundary — the epistemic remediations must reach a real
// agent through real writes, not only through the factories.
//
// Each case drives the gate the way an agent would hit it, and asserts the
// instruction it gets back is one it can actually execute.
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
  const headers = { "x-tenant": "tenant-A", authorization: "Bearer " + jwt };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `epistemic ${sub}`, domain: "d", target: "t" })).json();
  const claim = async (statement: string, extra: Record<string, unknown> = {}) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: "agent-1",
        statement,
        domainContext: "dc",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
        qualityStatus: "CNJ",
        ...extra,
      })
    ).json();
  const evidence = (claimId: string, evidenceType = "E:PRF") =>
    post("/evidence", {
      problemId: problem.id,
      claimId,
      supports: true,
      kind: "derivation",
      evidenceType,
      addedByAgentId: "agent-1",
      addedAt: iso,
      note: "in-session proof",
    });
  const verify = (claimId: string, result = true) =>
    post("/verifications", {
      claimId,
      verifiedByAgentId: "agent-1",
      verifiedAt: iso,
      verificationMethod: "CAS check",
      result,
      confidenceFromVerification: result ? "verified" : "low",
    });
  return { app, post, patch, get, problem, claim, evidence, verify };
}

describe("C+D — a 404 tells the agent which id failed", () => {
  it("carries the resource, the id and a create_or_fix_id remediation naming both", async () => {
    const { patch } = await ctx("nfd-identity");

    const res = await patch("/claims/claim:does-not-exist", { statement: "x" });

    expect(res.statusCode, res.body).toBe(404);
    const body = res.json();
    expect(body.code).toBe("ER:NFD");
    expect(body.detail).toContain("claim:does-not-exist");
    expect(body.violations[0]).toMatchObject({ value: "claim:does-not-exist", rule: "resource-exists" });
    expect(body.remediation).toMatchObject({ action: "create_or_fix_id", id: "claim:does-not-exist" });
  });
});

describe("D — add_evidence / record_verification (C2)", () => {
  it("a VRF claim with no evidence is told to add evidence, with the qualifying types", async () => {
    const { claim, patch } = await ctx("d-add-evidence");
    const c = await claim("Claim with no evidence at all.");

    const res = await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" });

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.law).toBe("C2");
    expect(body.remediation.action).toBe("add_evidence");
    expect(body.remediation.claimId).toBe(c.id);
    expect(body.remediation.acceptableEvidenceTypes).toContain("E:PRF");
  });

  it("a VRF claim WITH evidence but no verification record is told to record one", async () => {
    const { claim, evidence, patch } = await ctx("d-record-verification");
    const c = await claim("Claim with evidence but no verification.");
    expect((await evidence(c.id)).statusCode).toBe(201);

    const res = await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" });

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.remediation).toEqual({ action: "record_verification", claimId: c.id });
  });

  it("the two instructions are followable in sequence to reach VRF", async () => {
    const { claim, evidence, verify, patch } = await ctx("d-sequence");
    const c = await claim("Claim the agent walks to VRF.");

    const first = await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" });
    expect(first.json().remediation.action).toBe("add_evidence");
    expect((await evidence(c.id)).statusCode).toBe(201);

    const second = await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" });
    expect(second.json().remediation.action).toBe("record_verification");
    expect((await verify(c.id)).statusCode).toBe(201);

    const third = await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" });
    expect(third.statusCode, third.body).toBe(200);
  });
});

describe("C — nested and unrouted 404s", () => {
  it("points the violation at the parameter that was wrong, not at a generic /id", async () => {
    const { get } = await ctx("nfd-param");

    // A route addressing two resources: the problem exists, the session does not.
    const res = await get("/frame-sessions/fs:missing/slate");

    expect(res.statusCode, res.body).toBe(404);
    const body = res.json();
    expect(body.code).toBe("ER:NFD");
    expect(body.detail).toContain("fs:missing");
    expect(body.violations[0]).toMatchObject({ value: "fs:missing", rule: "resource-exists", expected: "FrameSession" });
    expect(body.remediation).toMatchObject({ action: "create_or_fix_id", resource: "FrameSession", id: "fs:missing" });
  });

  it("an unrouted path is not offered a resource to create", async () => {
    const { app } = await ctx("nfd-route");

    const res = await app.inject({ method: "GET", url: "/definitely-not-a-route" });

    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.code).toBe("ER:NFD");
    expect(body.detail).toBe("GET /definitely-not-a-route not found");
    expect(body.remediation).toEqual({ action: "abandon" });
  });
});

describe("D — supersede_instead (ADR-0003)", () => {
  it("a VRF demotion is told to supersede, not to correct a field", async () => {
    const { claim, evidence, verify, patch } = await ctx("d-supersede");
    const c = await claim("Claim verified then demoted.");
    await evidence(c.id);
    await verify(c.id);
    expect((await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" })).statusCode).toBe(200);

    const res = await patch(`/claims/${c.id}`, { qualityStatus: "ASR", changedByAgentId: "agent-1" });

    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.law).toBe("ADR-0003:claim-transition-matrix");
    expect(body.remediation).toEqual({ action: "supersede_instead", claimId: c.id });
    expect(body.violations[0].allowed).toEqual(["VRF", "RFT"]);
  });
});
