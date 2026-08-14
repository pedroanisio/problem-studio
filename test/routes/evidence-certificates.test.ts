// TDD (red) — ADR-0011: certificates for negative results (VISION v2:
// rerunnability is asymmetric). A negative without a certificate is
// admissible but marked; the sweep lists it for backfill.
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
  const problem = (await post("/problems", { title: `Cert ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `c-agent-${sub}`, type: "ai_model" })).json();
  const claim = (
    await post("/claims", { problemId: problem.id, agentId: agent.id, statement: `claim ${sub}`, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this" })
  ).json();
  const evidence = (body: Record<string, unknown>) =>
    post("/evidence", {
      problemId: problem.id,
      claimId: claim.id,
      kind: "derivation",
      addedByAgentId: agent.id,
      addedAt: iso,
      note: "substantiation",
      ...body,
    });
  return { post, get, problem, evidence };
}

describe("negative-result certificates (ADR-0011)", () => {
  it("a certificate reference + manifest root round-trip; malformed root is refused", async () => {
    const { get, evidence } = await ctx("roundtrip");
    const ok = await evidence({
      supports: false,
      evidenceType: "E:ENM",
      certificateRef: "unsat-proof bundle, exhaustive n<=668",
      certificateManifestRoot: "d".repeat(64),
    });
    expect(ok.statusCode, ok.body).toBe(201);
    const fetched = (await get(`/evidence/${ok.json().id}`)).json();
    expect(fetched.certificateManifestRoot).toBe("d".repeat(64));

    const bad = await evidence({ supports: false, evidenceType: "E:ENM", certificateManifestRoot: "nope" });
    expect(bad.statusCode).toBe(422);
  });

  it("the sweep lists uncertified negatives for backfill; certified ones are not listed", async () => {
    const { post, evidence, problem } = await ctx("backfill");
    const uncertified = (await evidence({ supports: false, evidenceType: "E:CTR" })).json();
    await evidence({
      supports: false,
      evidenceType: "E:ENM",
      certificateRef: "covering log",
      certificateManifestRoot: "e".repeat(64),
    });
    await evidence({ supports: true, evidenceType: "E:PRF" });

    const report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(report.uncertifiedNegatives).toEqual([uncertified.id]);
  });
});
