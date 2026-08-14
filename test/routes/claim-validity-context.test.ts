// TDD (red) — ADR-0010: FRAME-VISION claim validity context. The VISION's
// conceptual Claim carries scope/assumptions/valid_from/valid_until so a
// superseded claim can say WHAT it was true of. statement=proposition and
// domainContext≈scope already exist; this adds the missing three, optional
// and absent-when-unset.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `Validity ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `validity-agent-${sub}`, type: "ai_model" })).json();
  return { post, patch, get, problem, agent };
}

describe("claim validity context (ADR-0010)", () => {
  it("accepts assumptions + validFrom/validUntil on create and round-trips them", async () => {
    const { post, get, problem, agent } = await ctx("roundtrip");
    const created = await post("/claims", {
      problemId: problem.id,
      agentId: agent.id,
      statement: "F returns 42 for X",
      domainContext: "meta",
      kind: "empirical",
      falsifier: "a concrete counterexample would refute this",
      assumptions: ["commit abc123", "dataset v1"],
      validFrom: "2026-01-01T00:00:00.000Z",
      validUntil: "2026-06-01T00:00:00.000Z",
    });
    expect(created.statusCode, created.body).toBe(201);
    const fetched = (await get(`/claims/${created.json().id}`)).json();
    expect(fetched.assumptions).toEqual(["commit abc123", "dataset v1"]);
    expect(fetched.validFrom).toBe("2026-01-01T00:00:00.000Z");
    expect(fetched.validUntil).toBe("2026-06-01T00:00:00.000Z");
  });

  it("all three are optional and absent-when-unset (no nulls on the wire)", async () => {
    const { post, get, problem, agent } = await ctx("sparse");
    const created = await post("/claims", {
      problemId: problem.id,
      agentId: agent.id,
      statement: "sparse validity claim",
      domainContext: "meta",
      kind: "empirical",
      falsifier: "a concrete counterexample would refute this",
    });
    expect(created.statusCode).toBe(201);
    const fetched = (await get(`/claims/${created.json().id}`)).json();
    expect("assumptions" in fetched).toBe(false);
    expect("validFrom" in fetched).toBe(false);
    expect("validUntil" in fetched).toBe(false);
  });

  it("PATCH can set validUntil later (context closes without supersession)", async () => {
    const { post, patch, problem, agent } = await ctx("close");
    const created = (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement: "closable claim",
        domainContext: "meta",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();
    const updated = await patch(`/claims/${created.id}`, {
      validUntil: "2026-12-31T00:00:00.000Z",
      changedByAgentId: agent.id,
    });
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.json().validUntil).toBe("2026-12-31T00:00:00.000Z");
  });
});
