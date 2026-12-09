import { beforeEach, describe, expect, it } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });
const iso = "2026-01-01T00:00:00.000Z";

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  return { app, jwt };
}

async function createProblem(app: any, jwt: string) {
  const res = await app.inject({
    method: "POST",
    url: "/problems",
    headers: auth(jwt),
    payload: {
      title: "H(668)",
      domain: "combinatorics",
      target: "Hadamard matrix H(668)",
      statement: "exists H in {-1,1}^{668x668}: H H^T = 668 I",
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

async function getProblem(app: any, jwt: string, id: string) {
  const res = await app.inject({ method: "GET", url: `/problems/${id}`, headers: auth(jwt) });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

describe("FRAME DM-3 clauses and problem verdict derivation", () => {
  it("recomputes problem confidence/verdict from clause status changes", async () => {
    const { app, jwt } = await ctx();
    const problem = await createProblem(app, jwt);
    const post = (url: string, payload: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
    const agent = (await post("/agents", { name: "dm3-agent", type: "ai_model" })).json();

    // ADR-0035: a verdict-critical CS:SAT counts only while the claim it names
    // is established, so the orthogonality claim is taken to VRF first.
    const orthogonal = (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement: "The candidate matrix H satisfies H H^T = 668 I.",
        domainContext: "combinatorics",
        kind: "empirical",
        falsifier: "two distinct rows of H whose inner product is nonzero",
      })
    ).json();
    await post("/evidence", {
      problemId: problem.id, claimId: orthogonal.id, supports: true, kind: "computation", evidenceType: "E:CMP",
      addedByAgentId: agent.id, addedAt: iso, note: "Gram matrix computed",
    });
    await post("/verifications", {
      claimId: orthogonal.id, verifiedByAgentId: agent.id, verifiedAt: iso, verificationMethod: "Gram matrix recomputed",
      result: true, confidenceFromVerification: "verified",
    });
    const proved = await app.inject({
      method: "PATCH", url: `/claims/${orthogonal.id}`, headers: auth(jwt),
      payload: { qualityStatus: "VRF", changedByAgentId: agent.id },
    });
    expect(proved.statusCode, proved.body).toBe(200);

    const clauseRes = await app.inject({
      method: "POST",
      url: "/clauses",
      headers: auth(jwt),
      payload: {
        problemId: problem.id,
        // ADR-0035: the clause names the claim that establishes it.
        claimId: orthogonal.id,
        type: "CL:UNV",
        statement: "Every row is orthogonal to every other row.",
      },
    });
    expect(clauseRes.statusCode, clauseRes.body).toBe(201);
    const clause = clauseRes.json();
    expect(clause.status).toBe("CS:UCK");
    expect(clause.verdictCritical).toBe(true);

    let current = await getProblem(app, jwt, problem.id);
    expect(current.problemVerdict).toBe("V:RUV");
    expect(Number(current.verdictConfidence)).toBe(0);
    expect(current.verdictBasis).toContain("clauses:0/1");

    // frame-method §3.1: V:SOL is unreachable without an auditable GT-3 gate
    // record, so fire the verification gate before satisfying the clause.
    // ADR-0035: the record names the run that verified, with its canaries.
    const verifier = (
      await post("/trials", {
        problemId: problem.id,
        agentId: agent.id,
        timestamp: iso,
        strategy: { type: "ST:CON", description: "check the orthogonality certificate", basis: "SB:TXT", novelty: "NV:NEW" },
        execution: {
          stepsCompleted: 1,
          stepsTotal: 1,
          haltedReason: "HR:CMP",
          steps: [{ index: 0, action: "recompute H H^T", status: "VRF", evidence: "E:CMP" }],
        },
        outcome: "TO:PAR",
        canaries: [
          { name: "accepts the Sylvester H(4)", direction: "accept", passed: true },
          { name: "rejects H(4) with one entry flipped", direction: "reject", passed: true },
        ],
      })
    ).json();
    const gateRes = await app.inject({
      method: "POST",
      url: "/gate-records",
      headers: auth(jwt),
      payload: {
        problemId: problem.id,
        trialId: verifier.id,
        gate: "GT-3",
        tool: "TL:FV",
        query: "verify the orthogonality certificate",
        result: "holds",
      },
    });
    expect(gateRes.statusCode, gateRes.body).toBe(201);

    const updateRes = await app.inject({
      method: "POST",
      url: "/clause-status-updates",
      headers: auth(jwt),
      payload: {
        clauseId: clause.id,
        status: "CS:SAT",
        evidence: "E:CMP",
        toolRef: "gate-hadamard-orthogonality",
        at: iso,
      },
    });
    expect(updateRes.statusCode, updateRes.body).toBe(201);
    expect(updateRes.json().previousStatus).toBe("CS:UCK");

    const movedClause = await app.inject({ method: "GET", url: `/clauses/${clause.id}`, headers: auth(jwt) });
    expect(movedClause.statusCode, movedClause.body).toBe(200);
    expect(movedClause.json().status).toBe("CS:SAT");
    expect(movedClause.json().evidence).toBe("E:CMP");

    current = await getProblem(app, jwt, problem.id);
    expect(current.problemVerdict).toBe("V:SOL");
    expect(Number(current.verdictConfidence)).toBe(1);
    expect(current.verdictBasis).toContain("clauses:1/1");
  });

  it("rejects a solved problem verdict while a critical clause is violated", async () => {
    const { app, jwt } = await ctx();
    const problem = await createProblem(app, jwt);
    const clauseRes = await app.inject({
      method: "POST",
      url: "/clauses",
      headers: auth(jwt),
      payload: {
        problemId: problem.id,
        type: "CL:EXT",
        statement: "A constructive matrix is available.",
        status: "CS:VIO",
      },
    });
    expect(clauseRes.statusCode, clauseRes.body).toBe(201);

    const current = await getProblem(app, jwt, problem.id);
    expect(current.problemVerdict).toBe("V:UNA");
    expect(current.verdictBasis).toContain("CS:VIO invalidates V:SOL");

    const patch = await app.inject({
      method: "PATCH",
      url: `/problems/${problem.id}`,
      headers: auth(jwt),
      payload: { problemVerdict: "V:SOL", verdictConfidence: 1 },
    });
    expect(patch.statusCode, patch.body).toBe(422);
    expect(patch.json().detail).toContain("CS:VIO");
  });
});
