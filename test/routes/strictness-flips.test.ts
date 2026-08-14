// TDD (red) — ADR-0014, the v5.0.0 flips (RE-CRT-style strictness closure):
// a claim without a falsifier is no longer admissible, and a claim declaring
// minStrength cannot reach VRF on weaker evidence.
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
  const problem = (await post("/problems", { title: `Flip ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `fl-agent-${sub}`, type: "ai_model" })).json();
  return { post, patch, problem, agent };
}

describe("v5.0.0 strictness flips (ADR-0014)", () => {
  it("a claim without a falsifier is refused at admission", async () => {
    const { post, problem, agent } = await ctx("required");
    const bare = await post("/claims", {
      problemId: problem.id, agentId: agent.id, statement: "unfalsifiable-by-omission",
      domainContext: "meta", kind: "empirical",
    });
    expect(bare.statusCode, bare.body).toBe(422);
    expect(bare.body).toContain("falsifier");

    const good = await post("/claims", {
      problemId: problem.id, agentId: agent.id, statement: "the screen rejects all candidates",
      domainContext: "meta", kind: "empirical", falsifier: "exhibit one accepted candidate",
    });
    expect(good.statusCode, good.body).toBe(201);
  });

  it("minStrength gates VRF: cited evidence cannot verify a claim demanding checked", async () => {
    const { post, patch, problem, agent } = await ctx("minstrength");
    const claim = (
      await post("/claims", {
        problemId: problem.id, agentId: agent.id, statement: "requires machine checking",
        domainContext: "meta", kind: "empirical", falsifier: "a failing rerun",
        minStrength: "checked",
      })
    ).json();
    const evidence = (evidenceType: string) =>
      post("/evidence", {
        problemId: problem.id, claimId: claim.id, supports: true, kind: "citation", evidenceType,
        addedByAgentId: agent.id, addedAt: iso, note: "n",
      });
    await evidence("E:REF"); // cited — too weak
    await post("/verifications", {
      claimId: claim.id, verifiedByAgentId: agent.id, verifiedAt: iso, verificationMethod: "lit check",
      result: true, confidenceFromVerification: "verified",
    });
    const weak = await patch(`/claims/${claim.id}`, { qualityStatus: "VRF", changedByAgentId: agent.id });
    expect(weak.statusCode, weak.body).toBe(422);
    expect(weak.body).toContain("minStrength");

    await evidence("E:CMP"); // checked — meets the bar
    const strong = await patch(`/claims/${claim.id}`, { qualityStatus: "VRF", changedByAgentId: agent.id });
    expect(strong.statusCode, strong.body).toBe(200);
  });
});
