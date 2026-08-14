// TDD (red) — ADR-0011: evidence strength tiers on the wire. Strength is
// stamped at create (authored, or derived from evidenceType); `measured`
// demands an environment binding (VISION v2: a measurement is a fact about a
// host and a budget).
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
  const problem = (await post("/problems", { title: `Strength ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `s-agent-${sub}`, type: "ai_model" })).json();
  const claim = (
    await post("/claims", { problemId: problem.id, agentId: agent.id, statement: `claim ${sub}`, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this" })
  ).json();
  const evidence = (body: Record<string, unknown>) =>
    post("/evidence", {
      problemId: problem.id,
      claimId: claim.id,
      supports: true,
      kind: "derivation",
      addedByAgentId: agent.id,
      addedAt: iso,
      note: "substantiation",
      ...body,
    });
  return { get, evidence };
}

describe("evidence strength (ADR-0011)", () => {
  it("derives the default tier from evidenceType at create", async () => {
    const { get, evidence } = await ctx("derive");
    const prf = (await evidence({ evidenceType: "E:PRF" })).json();
    expect((await get(`/evidence/${prf.id}`)).json().strength).toBe("witnessed");
    const cmp = (await evidence({ evidenceType: "E:CMP" })).json();
    expect((await get(`/evidence/${cmp.id}`)).json().strength).toBe("checked");
    const ref = (await evidence({ evidenceType: "E:REF" })).json();
    expect((await get(`/evidence/${ref.id}`)).json().strength).toBe("cited");
  });

  it("heuristic evidence carries no strength (absent, not null)", async () => {
    const { get, evidence } = await ctx("heu");
    const heu = (await evidence({ evidenceType: "E:HEU" })).json();
    const fetched = (await get(`/evidence/${heu.id}`)).json();
    expect("strength" in fetched).toBe(false);
  });

  it("an authored strength overrides the derived default", async () => {
    const { get, evidence } = await ctx("authored");
    const row = (await evidence({ evidenceType: "E:CMP", strength: "witnessed" })).json();
    expect((await get(`/evidence/${row.id}`)).json().strength).toBe("witnessed");
  });

  it("measured requires an environment binding; the binding round-trips", async () => {
    const { get, evidence } = await ctx("measured");
    const bare = await evidence({ evidenceType: "E:CMP", strength: "measured" });
    expect(bare.statusCode, bare.body).toBe(422);
    const bound = await evidence({
      evidenceType: "E:CMP",
      strength: "measured",
      environment: { host: "pop-os", cpu: "x86_64", timeoutSeconds: 600 },
    });
    expect(bound.statusCode, bound.body).toBe(201);
    expect((await get(`/evidence/${bound.json().id}`)).json().environment).toMatchObject({ host: "pop-os" });
  });
});
