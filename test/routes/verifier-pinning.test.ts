// TDD (red) — ADR-0010: verifier pinning beyond trials. FRAME-VISION Evidence:
// admissible evidence names a rerunnable verifier with pinned identity. Trials
// already carry RE-CRT receipts (ADR-0004); ordinary Verification rows now can
// pin theirs too: verifierRef (tool/version/commit, free text) and
// verifierManifestRoot (sha256 hex, RE-CRT manifest-root discipline).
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
  const problem = (await post("/problems", { title: `Pin ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `pin-agent-${sub}`, type: "ai_model" })).json();
  const claim = (
    await post("/claims", { problemId: problem.id, agentId: agent.id, statement: `claim ${sub}`, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this" })
  ).json();
  const verification = (extra: Record<string, unknown>) =>
    post("/verifications", {
      claimId: claim.id,
      verifiedByAgentId: agent.id,
      verifiedAt: iso,
      verificationMethod: "CAS check",
      result: true,
      confidenceFromVerification: "verified",
      ...extra,
    });
  return { post, get, verification };
}

describe("verification verifier pinning (ADR-0010)", () => {
  it("accepts verifierRef + verifierManifestRoot and round-trips them", async () => {
    const { get, verification } = await ctx("roundtrip");
    const created = await verification({
      verifierRef: "sympy 1.13.1 @ commit abc123",
      verifierManifestRoot: "a".repeat(64),
    });
    expect(created.statusCode, created.body).toBe(201);
    const fetched = (await get(`/verifications/${created.json().id}`)).json();
    expect(fetched.verifierRef).toBe("sympy 1.13.1 @ commit abc123");
    expect(fetched.verifierManifestRoot).toBe("a".repeat(64));
  });

  it("refuses a malformed manifest root (must be 64 lowercase hex)", async () => {
    const { verification } = await ctx("badhex");
    expect((await verification({ verifierManifestRoot: "not-a-digest" })).statusCode).toBe(422);
    expect((await verification({ verifierManifestRoot: "A".repeat(64) })).statusCode).toBe(422);
  });

  it("both fields stay optional and absent-when-unset", async () => {
    const { get, verification } = await ctx("sparse");
    const created = await verification({});
    expect(created.statusCode).toBe(201);
    const fetched = (await get(`/verifications/${created.json().id}`)).json();
    expect("verifierRef" in fetched).toBe(false);
    expect("verifierManifestRoot" in fetched).toBe(false);
  });
});
