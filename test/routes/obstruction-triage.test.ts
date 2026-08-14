// TDD (red) — ADR-0008 API invariants for grounded triage, enforced at write
// time so a SHACL-invalid graph can never be stored (the RE-CRT type↔β
// invariant and v6.1 bipartite-defeat law, application-enforced):
//   Blocking → β = 1 · Partial → β ∈ (0,1) · Bypass → β = 0 · OpenBypass free
//   defeats[] only on (Open)Bypass rows, targeting only Blocking/Partial rows
//   bypass rows never block (blocks must be empty)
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
  const problem = (await post("/problems", { title: `Triage ${sub}`, domain: "meta", target: "t" })).json();
  const obstruction = (body: Record<string, unknown>) =>
    post("/obstructions", {
      problemId: problem.id,
      kind: "Computational",
      description: "d",
      formalStatement: "f",
      blocks: [],
      ...body,
    });
  return { post, patch, get, problem, obstruction };
}

describe("obstruction β invariant (type↔beta, RE-CRT §1.7)", () => {
  it("Blocking accepts β=1 and refuses any other β", async () => {
    const { obstruction } = await ctx("beta-blocking");
    expect((await obstruction({ severity: "Blocking", blockingStrength: 1 })).statusCode).toBe(201);
    const bad = await obstruction({ severity: "Blocking", blockingStrength: 0.7 });
    expect(bad.statusCode, bad.body).toBe(422);
  });

  it("Partial accepts β strictly in (0,1) and refuses the endpoints", async () => {
    const { obstruction } = await ctx("beta-partial");
    expect((await obstruction({ severity: "Partial", blockingStrength: 0.5 })).statusCode).toBe(201);
    expect((await obstruction({ severity: "Partial", blockingStrength: 1 })).statusCode).toBe(422);
    expect((await obstruction({ severity: "Partial", blockingStrength: 0 })).statusCode).toBe(422);
  });

  it("Bypass accepts β=0 and refuses any other β; OpenBypass takes any β in [0,1]", async () => {
    const { obstruction } = await ctx("beta-bypass");
    expect((await obstruction({ severity: "Bypass", blockingStrength: 0 })).statusCode).toBe(201);
    expect((await obstruction({ severity: "Bypass", blockingStrength: 0.2 })).statusCode).toBe(422);
    expect((await obstruction({ severity: "OpenBypass", blockingStrength: 0.4 })).statusCode).toBe(201);
  });

  it("β is optional everywhere (legacy rows have none)", async () => {
    const { obstruction } = await ctx("beta-optional");
    expect((await obstruction({ severity: "Blocking" })).statusCode).toBe(201);
    expect((await obstruction({ severity: "Bypass" })).statusCode).toBe(201);
  });
});

describe("bipartite defeat law (RE-CRT v6.1)", () => {
  it("defeats[] on a barrier row is refused — only bypasses attack", async () => {
    const { obstruction } = await ctx("bipartite-attacker");
    const barrier = (await obstruction({ severity: "Blocking" })).json();
    const bad = await obstruction({ severity: "Partial", defeats: [barrier.id] });
    expect(bad.statusCode, bad.body).toBe(422);
  });

  it("a defeat may only target Blocking/Partial rows — bypass-defeats-bypass is refused", async () => {
    const { obstruction } = await ctx("bipartite-target");
    const bypass = (await obstruction({ severity: "Bypass" })).json();
    const bad = await obstruction({ severity: "Bypass", defeats: [bypass.id] });
    expect(bad.statusCode, bad.body).toBe(422);
  });

  it("bypass rows must not block — blocks and defeats are different edges", async () => {
    const { obstruction } = await ctx("bypass-blocks");
    const bad = await obstruction({ severity: "Bypass", blocks: ["construction-1"] });
    expect(bad.statusCode, bad.body).toBe(422);
  });

  it("a defeat referencing an unknown obstruction is refused", async () => {
    const { obstruction } = await ctx("dangling");
    const bad = await obstruction({ severity: "Bypass", defeats: ["nope"] });
    expect([404, 422]).toContain(bad.statusCode);
  });

  it("PATCH cannot smuggle an invariant violation (severity flip on a defeat-holder)", async () => {
    const { patch, obstruction } = await ctx("patch-flip");
    const barrier = (await obstruction({ severity: "Blocking" })).json();
    const bypass = (await obstruction({ severity: "Bypass", defeats: [barrier.id] })).json();
    const flipped = await patch(`/obstructions/${bypass.id}`, { severity: "Blocking" });
    expect(flipped.statusCode, flipped.body).toBe(422);
  });
});

describe("grounded frontier end to end (GET /problems/:id/frontier)", () => {
  it("barrier blocks → FR:DED; validated bypass defeats it → FR:RTY with both in basis", async () => {
    const { post, get, problem, obstruction } = await ctx("frontier-e2e");
    const construction = (
      await post("/constructions", { problemId: problem.id, name: "route A", inputSpec: "i", outputSpec: "o", method: "m", coverage: "c" })
    ).json();

    const barrier = (await obstruction({ severity: "Blocking", blocks: [construction.id] })).json();
    let frontier = (await get(`/problems/${problem.id}/frontier`)).json();
    let entry = frontier.frontier.find((f: { strategy: string }) => f.strategy === construction.id);
    expect(entry.status).toBe("FR:DED");

    const bypass = (await obstruction({ severity: "Bypass", defeats: [barrier.id] })).json();
    frontier = (await get(`/problems/${problem.id}/frontier`)).json();
    entry = frontier.frontier.find((f: { strategy: string }) => f.strategy === construction.id);
    expect(entry.status, JSON.stringify(entry)).toBe("FR:RTY");
    expect(entry.basis).toEqual(expect.arrayContaining([barrier.id, bypass.id]));
  });

  it("an OpenBypass alone does not reinstate; promoting it to Bypass does", async () => {
    const { post, patch, get, problem, obstruction } = await ctx("frontier-promote");
    const construction = (
      await post("/constructions", { problemId: problem.id, name: "route B", inputSpec: "i", outputSpec: "o", method: "m", coverage: "c" })
    ).json();
    const barrier = (await obstruction({ severity: "Blocking", blocks: [construction.id] })).json();
    const open = (await obstruction({ severity: "OpenBypass", defeats: [barrier.id] })).json();

    let frontier = (await get(`/problems/${problem.id}/frontier`)).json();
    let entry = frontier.frontier.find((f: { strategy: string }) => f.strategy === construction.id);
    expect(entry.status).toBe("FR:DED");

    const promoted = await patch(`/obstructions/${open.id}`, { severity: "Bypass" });
    expect(promoted.statusCode, promoted.body).toBe(200);
    frontier = (await get(`/problems/${problem.id}/frontier`)).json();
    entry = frontier.frontier.find((f: { strategy: string }) => f.strategy === construction.id);
    expect(entry.status).toBe("FR:RTY");
  });
});
