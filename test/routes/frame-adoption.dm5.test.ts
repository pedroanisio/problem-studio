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

async function post(app: any, jwt: string, url: string, payload: Record<string, unknown>) {
  const res = await app.inject({ method: "POST", url, headers: auth(jwt), payload });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe("FRAME DM-5 attack history", () => {
  it("persists a proposed-trial to trial trace and lets executed trials move the frontier", async () => {
    const { app, jwt } = await ctx();
    const problem = await post(app, jwt, "/problems", { title: "H(668)", domain: "combinatorics", target: "H(668)" });
    const construction = await post(app, jwt, "/constructions", {
      problemId: problem.id,
      name: "Bounded search",
      inputSpec: "partial seed",
      outputSpec: "candidate matrix",
      method: "enumeration",
      coverage: "n=668",
    });
    const frameSession = await post(app, jwt, "/frame-sessions", {
      problemId: problem.id,
      agentId: "agent-1",
      formalizationLevel: "FL-2",
      toolsAvailable: ["TL:CAS"],
      startedAt: iso,
      verdict: "V:RUV",
      confidence: 0.5,
      terminationReason: "TM-2",
    });
    await post(app, jwt, "/directions", {
      problemId: problem.id,
      directionId: construction.id,
      status: "FR:UNT",
      label: "Bounded search",
    });
    const proposed = await post(app, jwt, "/proposed-trials", {
      problemId: problem.id,
      sessionId: frameSession.id,
      directionId: construction.id,
      label: "Try bounded enumeration",
      strategyType: "ST:SEA",
      basis: "SB:HEU",
      novelty: "NV:NEW",
      operator: "SBO-1",
      plannedSteps: ["enumerate candidates", "score defect"],
      toolNeeds: ["TL:CAS"],
      expectedLeverage: "finds partial residue",
      risk: "timeout",
      frontier: "FR:UNT",
    });

    const trial = await post(app, jwt, "/trials", {
      problemId: problem.id,
      frameSessionId: frameSession.id,
      agentId: "agent-1",
      timestamp: iso,
      targets: [],
      discharges: construction.id,
      proposalId: proposed.id,
      strategy: {
        type: "ST:SEA",
        description: "bounded enumeration",
        basis: "SB:HEU",
        novelty: "NV:NEW",
      },
      execution: {
        stepsCompleted: 1,
        stepsTotal: 2,
        haltedReason: "HR:CMP",
        steps: [{ index: 0, action: "enumerate", status: "DRV", evidence: "E:CMP" }],
        progressMetrics: [{ label: "defect", value: 12, direction: "minimize", target: 0, isExact: false }],
      },
      outcome: "TO:PAR",
      insights: [
        {
          id: "I-partial-search",
          type: "IN:CST",
          scope: "IS:LOC",
          confidence: "E:CMP",
          statement: "search narrowed feasible candidates",
          actionable: true,
        },
      ],
      residue: { reusable: true, artifacts: [{ type: "AR:CMP", description: "candidate cache" }] },
      provenance: "session-fixture",
    });
    expect(trial.proposalId).toBe(proposed.id);

    await post(app, jwt, "/gate-records", {
      problemId: problem.id,
      sessionId: frameSession.id,
      gate: "GT-1",
      tool: "TL:CAS",
      query: "validate partial residue",
      result: "partial",
      producesEvidence: "E:CMP",
    });
    await post(app, jwt, "/structural-scans", {
      problemId: problem.id,
      sessionId: frameSession.id,
      sTuple: [{ layer: "S:O", name: "object", content: "H(668)", status: "ASR" }],
      operatorAssessments: [{ operator: "SBO-1", diagnostics: "searchable", affirmativeCount: 1, rank: "HIGH" }],
      rankedCandidates: [{ order: 1, directionId: construction.id, label: "Bounded search", primaryOperator: "SBO-1" }],
    });

    const frontier = await app.inject({
      method: "GET",
      url: `/problems/${problem.id}/frontier`,
      headers: auth(jwt),
    });
    expect(frontier.statusCode, frontier.body).toBe(200);
    expect(frontier.json().frontier).toContainEqual({
      strategy: construction.id,
      status: "FR:PRM",
      basis: [trial.id],
      priority: null,
      note: "Bounded search",
    });
  });
});
