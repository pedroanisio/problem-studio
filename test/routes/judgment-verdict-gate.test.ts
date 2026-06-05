// Option A — the EPCL entailment gate, restored end-to-end.
//
// Before this change the judgment verdicts V:IMP/V:ENC/V:OPN were enum-legal but
// (a) accepted with zero supporting evidence and (b) silently clobbered to V:UNA
// by the clause-driven recompute. This exercises the full stack (Zod + factory
// gate + recompute) via the pg-mem harness to prove:
//   • V:OPN requires ≥1 reference (EPCL RULE V-7)
//   • V:IMP requires a complete impossibility provenance (EPCL RULE V-3/P-1)
//   • V:ENC requires an existence proof whose parameterRange is asserted to cover
//     the problem's (EPCL RULE V-9/VU-2) — coverage is explicit, never inferred
//   • an asserted judgment verdict survives a later clause mutation (durability)
import { beforeEach, describe, expect, it } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });
const iso = "2026-06-04T00:00:00.000Z";

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  return { app, jwt };
}

async function newProblem(app: any, jwt: string, over: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: "POST",
    url: "/problems",
    headers: auth(jwt),
    payload: { title: "P", domain: "d", target: "t", ...over },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

async function patchVerdict(app: any, jwt: string, id: string, payload: Record<string, unknown>) {
  return app.inject({ method: "PATCH", url: `/problems/${id}`, headers: auth(jwt), payload });
}

async function addWork(app: any, jwt: string, over: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: "POST",
    url: "/works",
    headers: auth(jwt),
    payload: { kind: "journal-article", title: "W", ...over },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

async function addQuotation(app: any, jwt: string, problemId: string, workId: string, over: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: "POST",
    url: "/quotations",
    headers: auth(jwt),
    payload: { problemId, workId, locator: "Thm 1", body: "the formal statement", bodyLanguage: "en", ...over },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe("V:OPN gate — requires ≥1 reference (EPCL RULE V-7)", () => {
  it("rejects V:OPN on a problem with no references", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:OPN" });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain("V:OPN requires ≥1 reference");
  });

  it("accepts V:OPN once a reference is cited", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    const w = await addWork(app, jwt, { authorsFreeText: ["Zudilin"], year: 2001 });
    await addQuotation(app, jwt, p.id, w.id);
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:OPN" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().problemVerdict).toBe("V:OPN");
  });
});

describe("V:IMP gate — requires a complete impossibility provenance (EPCL RULE V-3/P-1)", () => {
  it("rejects V:IMP with no cited theorem", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:IMP" });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain("V:IMP requires a cited impossibility theorem");
  });

  it("rejects V:IMP when the cited work lacks authors/year", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    const w = await addWork(app, jwt); // no authorsFreeText, no year
    await addQuotation(app, jwt, p.id, w.id);
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:IMP" });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain("V:IMP provenance requires authors");
  });

  it("accepts V:IMP with authors, year, and a quoted statement", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    const w = await addWork(app, jwt, { authorsFreeText: ["Bruck", "Ryser"], year: 1949 });
    await addQuotation(app, jwt, p.id, w.id, { body: "no such design exists for these parameters" });
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:IMP" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().problemVerdict).toBe("V:IMP");
  });
});

describe("V:ENC gate — existence proof must cover the parameter range (EPCL RULE V-9/VU-2)", () => {
  async function provedModel(app: any, jwt: string, problemId: string, over: Record<string, unknown> = {}) {
    const res = await app.inject({
      method: "POST",
      url: "/formal-models",
      headers: auth(jwt),
      payload: {
        problemId,
        modelType: "solution-profile",
        payload: { note: "existence theorem" },
        status: "Proved",
        parameterRange: "all even n",
        coversParameterRange: true,
        ...over,
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  }

  it("rejects V:ENC with no existence proof", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt, { parameterRange: "n = 668" });
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:ENC" });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain("V:ENC requires a cited existence proof");
  });

  it("rejects V:ENC when coverage is not explicitly asserted (keyword presence is not entailment)", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    await provedModel(app, jwt, p.id, { coversParameterRange: false });
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:ENC", parameterRange: "n = 668" });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain("coversParameterRange");
  });

  it("rejects V:ENC when the problem has no parameterRange to compare against", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    await provedModel(app, jwt, p.id);
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:ENC" });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain("V:ENC requires the problem's parameterRange");
  });

  it("accepts V:ENC with a Proved model whose range is asserted to cover the problem", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    await provedModel(app, jwt, p.id);
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:ENC", parameterRange: "n = 4" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().problemVerdict).toBe("V:ENC");
  });

  it("accepts V:ENC backed by a cited Work (no FormalModel) whose range covers the problem", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    const w = await addWork(app, jwt, {
      authorsFreeText: ["Keevash"],
      year: 2014,
      peerReview: "peer-reviewed",
      parameterRange: "all sufficiently large n",
      coversParameterRange: true,
    });
    await addQuotation(app, jwt, p.id, w.id, { body: "existence holds for the stated range" });
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:ENC", parameterRange: "n = 4" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().problemVerdict).toBe("V:ENC");
  });

  it("rejects V:ENC when the only existence-proof work is unpublished (not confirmable)", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    const w = await addWork(app, jwt, {
      peerReview: "unpublished",
      parameterRange: "all n",
      coversParameterRange: true,
    });
    await addQuotation(app, jwt, p.id, w.id);
    const res = await patchVerdict(app, jwt, p.id, { problemVerdict: "V:ENC", parameterRange: "n = 4" });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain("verified or independently confirmable");
  });
});

describe("judgment-verdict durability — survives a later clause mutation", () => {
  it("preserves V:OPN when a clause is added afterwards (no silent clobber to V:UNA)", async () => {
    const { app, jwt } = await ctx();
    const p = await newProblem(app, jwt);
    const w = await addWork(app, jwt, { authorsFreeText: ["Fischler"], year: 2004 });
    await addQuotation(app, jwt, p.id, w.id);
    expect((await patchVerdict(app, jwt, p.id, { problemVerdict: "V:OPN" })).statusCode).toBe(200);

    const clause = await app.inject({
      method: "POST",
      url: "/clauses",
      headers: auth(jwt),
      payload: { problemId: p.id, type: "CL:UNV", statement: "holds for all n", status: "CS:UCK" },
    });
    expect(clause.statusCode, clause.body).toBe(201);

    const after = await app.inject({ method: "GET", url: `/problems/${p.id}`, headers: auth(jwt) });
    expect(after.json().problemVerdict).toBe("V:OPN");
    expect(after.json().verdictBasis).toContain("preserved V:OPN");
  });
});
