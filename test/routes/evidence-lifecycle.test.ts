// TDD (red) — ADR-0011: the evidence lifecycle (VISION v2). valid → voided is
// one-way, demands an audit note, stamps voidedAt server-side — and voiding
// demotes dependents to OPEN, never refuted: a bad harness does not make true
// mathematics false; it makes it unsupported.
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
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `Lifecycle ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `l-agent-${sub}`, type: "ai_model" })).json();
  const claim = (
    await post("/claims", { problemId: problem.id, agentId: agent.id, statement: `claim ${sub}`, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this" })
  ).json();
  const evidence = async (extra: Record<string, unknown> = {}) =>
    (
      await post("/evidence", {
        problemId: problem.id,
        claimId: claim.id,
        supports: true,
        kind: "derivation",
        evidenceType: "E:PRF",
        addedByAgentId: agent.id,
        addedAt: iso,
        note: "substantiation",
        ...extra,
      })
    ).json();
  const makeVrf = async () => {
    await post("/verifications", {
      claimId: claim.id,
      verifiedByAgentId: agent.id,
      verifiedAt: iso,
      verificationMethod: "CAS check",
      result: true,
      confidenceFromVerification: "verified",
    });
    const r = await patch(`/claims/${claim.id}`, { qualityStatus: "VRF", changedByAgentId: agent.id });
    if (r.statusCode !== 200) throw new Error(`makeVrf: ${r.body}`);
  };
  return { post, patch, get, problem, agent, claim, evidence, makeVrf };
}

describe("evidence lifecycle (ADR-0011)", () => {
  it("evidence is born valid; voiding requires a voidNote and stamps voidedAt server-side", async () => {
    const { patch, get, evidence } = await ctx("void");
    const row = await evidence();
    expect((await get(`/evidence/${row.id}`)).json().lifecycle).toBe("valid");

    const bare = await patch(`/evidence/${row.id}`, { lifecycle: "voided" });
    expect(bare.statusCode, bare.body).toBe(422);

    const voided = await patch(`/evidence/${row.id}`, { lifecycle: "voided", voidNote: "harness used wrong seed range" });
    expect(voided.statusCode, voided.body).toBe(200);
    const after = (await get(`/evidence/${row.id}`)).json();
    expect(after.lifecycle).toBe("voided");
    expect(after.voidNote).toBe("harness used wrong seed range");
    expect(after.voidedAt).toBeDefined();
  });

  it("voiding is terminal: voided → valid is refused", async () => {
    const { patch, evidence } = await ctx("terminal");
    const row = await evidence();
    await patch(`/evidence/${row.id}`, { lifecycle: "voided", voidNote: "corrupted run" });
    const revive = await patch(`/evidence/${row.id}`, { lifecycle: "valid" });
    expect(revive.statusCode, revive.body).toBe(422);
  });

  it("the sweep demotes a VRF claim whose ONLY support is voided — to OPN, never RFT", async () => {
    const { post, patch, get, problem, claim, evidence, makeVrf } = await ctx("demote");
    const row = await evidence();
    await makeVrf();
    await patch(`/evidence/${row.id}`, { lifecycle: "voided", voidNote: "environment drift" });

    const report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    const demotion = report.demotions.find((d: { claimId: string }) => d.claimId === claim.id);
    expect(demotion, JSON.stringify(report.demotions)).toBeDefined();
    expect(demotion.to).toBe("OPN");
    expect(demotion.causes).toContain(row.id);
    expect((await get(`/claims/${claim.id}`)).json().qualityStatus).toBe("OPN");
  });

  it("a claim keeping one valid support survives the sweep", async () => {
    const { post, patch, problem, evidence, makeVrf } = await ctx("survive");
    const bad = await evidence({ note: "will be voided" });
    await evidence({ note: "stays valid" });
    await makeVrf();
    await patch(`/evidence/${bad.id}`, { lifecycle: "voided", voidNote: "one harness failed" });
    const report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(report.demotions).toHaveLength(0);
  });
});
