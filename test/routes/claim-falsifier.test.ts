// TDD (red) — ADR-0011: falsifier admission (VISION v2 "No claim without a
// falsifier"). Batch 1 ships the field OPTIONAL plus the syntactic gate (a
// falsifier that merely restates the claim is refused) and the sweep lint;
// the hard requirement flips in Batch 4.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `Falsifier ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `f-agent-${sub}`, type: "ai_model" })).json();
  const claim = (body: Record<string, unknown>) =>
    post("/claims", {
      problemId: problem.id,
      agentId: agent.id,
      domainContext: "meta",
      kind: "empirical",
      ...body,
    });
  return { post, get, problem, claim };
}

describe("claim falsifier (ADR-0011)", () => {
  it("a concrete falsifier round-trips; absence is refused since the v5.0.0 flip", async () => {
    const { claim, get } = await ctx("ok");
    const withF = await claim({
      statement: "Every H(668) candidate passes the parity screen",
      falsifier: "exhibit one candidate matrix failing the parity screen",
    });
    expect(withF.statusCode, withF.body).toBe(201);
    expect((await get(`/claims/${withF.json().id}`)).json().falsifier).toBe(
      "exhibit one candidate matrix failing the parity screen",
    );
    // v5.0.0 flip (ADR-0014): admission without a falsifier is now refused —
    // the Batch-1 grace period ended as scheduled.
    const without = await claim({ statement: "claim without falsifier is refused" });
    expect(without.statusCode).toBe(422);
  });

  it("refuses a falsifier that merely restates the claim (normalized equality or containment)", async () => {
    const { claim } = await ctx("restate");
    const equal = await claim({
      statement: "The sky is blue",
      falsifier: "  the SKY is   blue ",
    });
    expect(equal.statusCode, equal.body).toBe(422);
    const containing = await claim({
      statement: "The sky is blue",
      falsifier: "show that it is false that the sky is blue",
    });
    expect(containing.statusCode, containing.body).toBe(422);
  });

  it("the sweep lints falsifier coverage: missing count + vacuous ids", async () => {
    const { post, claim, problem } = await ctx("lint");
    await claim({ statement: "covered claim", falsifier: "a counterexample input under 100" });
    // Post-flip, missing falsifiers can only be LEGACY rows; new admissions
    // always carry one, so a fresh problem lints clean.
    const report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(report.falsifiers).toBeDefined();
    expect(report.falsifiers.missing).toBe(0);
    expect(report.falsifiers.vacuous).toEqual([]);
  });
});
