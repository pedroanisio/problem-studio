// TDD (red) — ADR-0009: POST /problems/{id}/sweep, the enumeration sweep.
// FRAME-VISION Enumeration: rerun every available verifier, traverse the
// depends_on DAG, demote claims whose justification no longer holds, and —
// when a frame session is supplied — record what was reopened as THIS
// session's contested dispositions (Phase 1 machinery). Demotion is a SYSTEM
// DERIVATION (like recomputeProblemVerdict), not an authored transition: the
// authored matrix still forbids clients writing VRF→OPN; the sweep records a
// GT-3 gate record per demotion so the act itself is evidence-gated.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { premiseSession } from "../_helpers/premiseSession.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const iso = "2026-01-01T00:00:00.000Z";

beforeEach(() => {
  __resetRateLimit();
  delete process.env.DOC_RAY_URL;
  delete process.env.DOC_RAY_MCP_URL;
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.DOC_RAY_URL;
});

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `Sweep ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `sweep-agent-${sub}`, type: "ai_model" })).json();

  const claim = async (statement: string) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement,
        domainContext: "meta",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
        qualityStatus: "CNJ",
      })
    ).json();

  const makeVrf = async (c: { id: string }) => {
    await post("/evidence", {
      problemId: problem.id,
      claimId: c.id,
      supports: true,
      kind: "derivation",
      evidenceType: "E:PRF",
      addedByAgentId: agent.id,
      addedAt: iso,
      note: "proof",
    });
    await post("/verifications", {
      claimId: c.id,
      verifiedByAgentId: agent.id,
      verifiedAt: iso,
      verificationMethod: "CAS check",
      result: true,
      confidenceFromVerification: "verified",
    });
    const r = await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: agent.id });
    if (r.statusCode !== 200) throw new Error(`makeVrf failed: ${r.body}`);
  };

  const makeRft = async (c: { id: string }) => {
    await post("/evidence", {
      problemId: problem.id,
      claimId: c.id,
      supports: false,
      kind: "exemplar",
      evidenceType: "E:CTR",
      addedByAgentId: agent.id,
      addedAt: iso,
      note: "contrary",
    });
    await post("/verifications", {
      claimId: c.id,
      verifiedByAgentId: agent.id,
      verifiedAt: iso,
      verificationMethod: "counterexample check",
      result: false,
      confidenceFromVerification: "verified",
    });
    const r = await patch(`/claims/${c.id}`, { qualityStatus: "RFT", lifecyclePhase: "SUP", lifecycleStatus: "refuted", changedByAgentId: agent.id });
    if (r.statusCode !== 200) throw new Error(`makeRft failed: ${r.body}`);
  };

  // ADR-0021: depends_on is a premise-bearing write. Fixture, not subject.
  const premises = premiseSession(post, problem.id, agent.id);
  const dependsOn = async (from: { id: string }, to: { id: string }) =>
    post("/claim-relationships", {
      problemId: problem.id, fromClaimId: from.id, toClaimId: to.id, type: "depends_on",
      frameSessionId: await premises.accept(to.id),
    });

  return { post, patch, get, problem, agent, claim, makeVrf, makeRft, dependsOn };
}

describe("POST /problems/{id}/sweep — structural demotion", () => {
  it("demotes a VRF claim whose dependency was refuted; mints a GT-3 gate record; second sweep is a no-op", async () => {
    const { post, get, problem, claim, makeVrf, makeRft, dependsOn } = await ctx("demote");
    const dep = await claim("the dependency");
    const main = await claim("the dependent result");
    await dependsOn(main, dep);
    await makeVrf(dep);
    await makeVrf(main);
    await makeRft(dep);

    const res = await post(`/problems/${problem.id}/sweep`, {});
    expect(res.statusCode, res.body).toBe(200);
    const report = res.json();
    expect(report.problemId).toBe(problem.id);
    expect(report.demotions).toHaveLength(1);
    expect(report.demotions[0]).toMatchObject({ claimId: main.id, from: "VRF", to: "OPN", causes: [dep.id] });

    const after = (await get(`/claims/${main.id}`)).json();
    expect(after.qualityStatus).toBe("OPN");

    const gates = (await get(`/gate-records?problem_id=${problem.id}`)).json();
    const rows: Array<Record<string, unknown>> = gates.items ?? gates;
    const sweepGate = rows.find((g) => g["gate"] === "GT-3" && String(g["query"]).includes(main.id));
    expect(sweepGate, JSON.stringify(rows)).toBeDefined();

    const again = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(again.demotions).toHaveLength(0);
  });

  it("the sweep is a system derivation: the authored route still refuses VRF→OPN", async () => {
    const { patch, claim, makeVrf, agent } = await ctx("authored-guard");
    const c = await claim("authored demotion must stay illegal");
    await makeVrf(c);
    const authored = await patch(`/claims/${c.id}`, { qualityStatus: "OPN", changedByAgentId: agent.id });
    expect(authored.statusCode, authored.body).toBe(422);
  });

  it("records contested dispositions on the supplied frame session for every demoted claim", async () => {
    const { post, get, problem, agent, claim, makeVrf, makeRft, dependsOn } = await ctx("dispositions");
    const dep = await claim("dep");
    const main = await claim("main");
    await dependsOn(main, dep);
    await makeVrf(main);
    await makeRft(dep);
    const session = (
      await post("/frame-sessions", { problemId: problem.id, agentId: agent.id, formalizationLevel: "FL-2", startedAt: iso })
    ).json();

    const report = (await post(`/problems/${problem.id}/sweep`, { frameSessionId: session.id })).json();
    expect(report.frameSessionId).toBe(session.id);
    expect(report.contested).toContain(main.id);

    const slate = (await get(`/frame-sessions/${session.id}/slate`)).json();
    const row = slate.claims.find((r: { claimId: string }) => r.claimId === main.id);
    expect(row.sessionDisposition).toBe("contested");
    expect(row.dispositionRationale).toMatch(/sweep/i);
  });

  it("404s for an unknown problem and reports all-zero on a healthy problem", async () => {
    const { post, problem } = await ctx("healthy");
    expect((await post("/problems/nope/sweep", {})).statusCode).toBe(404);
    const report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(report.demotions).toEqual([]);
    expect(report.quotations).toMatchObject({ rechecked: 0, mismatched: 0, unreachable: 0 });
  });
});

describe("POST /problems/{id}/sweep — quotation re-verification", () => {
  async function quotationCtx(sub: string, spanText: string) {
    const c = await ctx(sub);
    const work = (
      await c.post("/works", { kind: "book", title: "W", language: "en" })
    ).json();
    const quotation = (
      await c.post("/quotations", {
        problemId: c.problem.id,
        workId: work.id,
        locator: "p. 1",
        body: "the quoted sentence",
        bodyLanguage: "en",
        sourceLocator: { system: "doc-ray", documentId: "d0c-1", ordinalStart: 1, ordinalEnd: 1 },
      })
    ).json();
    process.env.DOC_RAY_URL = "http://doc-ray.local";
    vi.stubGlobal("fetch", async () =>
      new Response(
        JSON.stringify({ data: { document: { sentences: [{ ordinal: 1, text: spanText, charStart: 0, charEnd: 10 }] } } }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const resolved = await c.post(`/quotations/${quotation.id}/resolve`);
    if (resolved.statusCode !== 200) throw new Error(`initial resolve failed: ${resolved.body}`);
    return { ...c, quotation };
  }

  it("re-resolves previously resolved quotations and reports a new mismatch (source drifted)", async () => {
    const c = await quotationCtx("q-drift", "the quoted sentence in its span");
    // The source changes under the citation:
    vi.stubGlobal("fetch", async () =>
      new Response(
        JSON.stringify({ data: { document: { sentences: [{ ordinal: 1, text: "entirely different now", charStart: 0, charEnd: 10 }] } } }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const report = (await c.post(`/problems/${c.problem.id}/sweep`, {})).json();
    expect(report.quotations).toMatchObject({ rechecked: 1, mismatched: 1, unreachable: 0 });

    const q = (await c.get(`/quotations/${c.quotation.id}`)).json();
    expect(q.resolvedMatch).toBe(false);
  });

  it("an unreachable source is reported and records nothing (the resolve law)", async () => {
    const c = await quotationCtx("q-unreach", "the quoted sentence in its span");
    vi.stubGlobal("fetch", async () => {
      throw new Error("ECONNREFUSED");
    });
    const report = (await c.post(`/problems/${c.problem.id}/sweep`, {})).json();
    expect(report.quotations).toMatchObject({ rechecked: 1, unreachable: 1 });
    const q = (await c.get(`/quotations/${c.quotation.id}`)).json();
    expect(q.resolvedMatch).toBe(true);
  });
});

describe("POST /problems/{id}/sweep — ADR-0010 extensions", () => {
  it("weakestLink is opt-in: default sweep spares VRF-atop-CNJ; the flag demotes it", async () => {
    const { post, get, problem, claim, makeVrf, dependsOn } = await ctx("weakest");
    const dep = await claim("merely conjectured dependency");
    const main = await claim("verified result atop a conjecture");
    await dependsOn(main, dep);
    await makeVrf(main);

    const off = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(off.demotions).toHaveLength(0);

    const on = (await post(`/problems/${problem.id}/sweep`, { weakestLink: true })).json();
    expect(on.demotions).toHaveLength(1);
    expect(on.demotions[0]).toMatchObject({ claimId: main.id, causes: [dep.id] });
    expect((await get(`/claims/${main.id}`)).json().qualityStatus).toBe("OPN");
  });

  it("reports stale defeat edges (target no longer a barrier) without mutating them", async () => {
    const { post, patch, problem } = await ctx("stale");
    const obstruction = (body: Record<string, unknown>) =>
      post("/obstructions", {
        problemId: problem.id,
        kind: "Computational",
        description: "d",
        formalStatement: "f",
        blocks: [],
        ...body,
      });
    const barrier = (await obstruction({ severity: "Blocking" })).json();
    const bypass = (await obstruction({ severity: "Bypass", defeats: [barrier.id] })).json();
    // The barrier is re-pointed to OpenBypass (legal: no blocks, no defeats) —
    // the bypass's defeat edge is now stale (ADR-0008 §2.5).
    const flip = await patch(`/obstructions/${barrier.id}`, { severity: "OpenBypass" });
    expect(flip.statusCode, flip.body).toBe(200);

    const report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(report.staleDefeats).toHaveLength(1);
    expect(report.staleDefeats[0]).toMatchObject({ obstructionId: bypass.id, targetId: barrier.id, targetSeverity: "OpenBypass" });
  });

  it("a healthy sweep reports an empty staleDefeats array", async () => {
    const { post, problem } = await ctx("stale-empty");
    const report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(report.staleDefeats).toEqual([]);
  });
});

describe("POST /problems/{id}/sweep — budgeted, resumable (ADR-0013)", () => {
  async function twoQuotations(sub: string) {
    const c = await ctx(sub);
    const work = (await c.post("/works", { kind: "book", title: "W", language: "en" })).json();
    const mkQuotation = async (n: number) =>
      (
        await c.post("/quotations", {
          problemId: c.problem.id,
          workId: work.id,
          locator: `p. ${n}`,
          body: "the quoted sentence",
          bodyLanguage: "en",
          sourceLocator: { system: "doc-ray", documentId: `d0c-${n}`, ordinalStart: 1, ordinalEnd: 1 },
        })
      ).json();
    const q1 = await mkQuotation(1);
    const q2 = await mkQuotation(2);
    process.env.DOC_RAY_URL = "http://doc-ray.local";
    vi.stubGlobal("fetch", async () =>
      new Response(
        JSON.stringify({ data: { document: { sentences: [{ ordinal: 1, text: "the quoted sentence in span", charStart: 0, charEnd: 10 }] } } }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    for (const q of [q1, q2]) {
      const r = await c.post(`/quotations/${q.id}/resolve`);
      if (r.statusCode !== 200) throw new Error(`resolve: ${r.body}`);
    }
    return { ...c, q1, q2 };
  }

  it("budget bounds rechecks: coverage 'partial' with the frontier counted; derivation still runs fully", async () => {
    const c = await twoQuotations("budget");
    const report = (await c.post(`/problems/${c.problem.id}/sweep`, { budget: 1 })).json();
    expect(report.coverage).toBe("partial");
    expect(report.quotations.rechecked).toBe(1);
    expect(report.frontier).toMatchObject({ quotationsRemaining: 1 });
  });

  it("without a budget, coverage is 'full' and the frontier is empty", async () => {
    const c = await twoQuotations("full");
    const report = (await c.post(`/problems/${c.problem.id}/sweep`, {})).json();
    expect(report.coverage).toBe("full");
    expect(report.frontier).toMatchObject({ quotationsRemaining: 0 });
    expect(report.quotations.rechecked).toBe(2);
  });

  it("resumption is natural: the budgeted sweep re-stamps what it processed, so the next run takes the other (oldest first)", async () => {
    const c = await twoQuotations("resume");
    const first = (await c.post(`/problems/${c.problem.id}/sweep`, { budget: 1 })).json();
    const second = (await c.post(`/problems/${c.problem.id}/sweep`, { budget: 1 })).json();
    expect(first.quotations.rechecked).toBe(1);
    expect(second.quotations.rechecked).toBe(1);
    const q1After = (await c.get(`/quotations/${c.q1.id}`)).json();
    const q2After = (await c.get(`/quotations/${c.q2.id}`)).json();
    // Both were re-verified across the two runs (distinct resolvedAt stamps).
    expect(q1After.resolvedAt).not.toBe(q2After.resolvedAt);
  });
});
