import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: `Bearer ${jwt}` });
const iso = "2026-06-05T00:00:00.000Z";

async function ctx() {
  process.env.LOG_LEVEL = "silent";
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  return { app, jwt };
}

async function post(app: any, jwt: string, url: string, payload: Record<string, unknown>) {
  const res = await app.inject({ method: "POST", url, headers: auth(jwt), payload });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

async function get(app: any, jwt: string, url: string) {
  const res = await app.inject({ method: "GET", url, headers: auth(jwt) });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

describe("FRAME unified-fixture gap-closure resources", () => {
  it("round-trips directions, process records, tooling updates, and archived tombstones", async () => {
    const { app, jwt } = await ctx();
    const problem = await post(app, jwt, "/problems", {
      title: "Book Ramsey",
      domain: "combinatorics",
      target: "R(B_n, B_n)",
    });
    const agent = await post(app, jwt, "/agents", {
      type: "ai_model",
      name: "Fixture loader",
      firstSeen: iso,
      lastSeen: iso,
    });

    const direction = await post(app, jwt, "/directions", {
      problemId: problem.id,
      directionId: "D-reduction",
      status: "FR:PRM",
      label: "Codegree reduction",
      basis: ["trial:t-reduce"],
    });
    expect(direction.proposed).toBe(false);
    expect((await get(app, jwt, `/directions/${direction.id}`)).directionId).toBe("D-reduction");

    const proposedDirection = await post(app, jwt, "/directions", {
      problemId: problem.id,
      directionId: "D-epoch-ingest",
      status: "FR:PRM",
      label: "epoch ingest",
      basis: ["review-patch:book-ramsey-2026-06-05"],
      proposed: true,
    });
    expect(proposedDirection.proposed).toBe(true);

    const resumption = await post(app, jwt, "/resumptions", {
      problemId: problem.id,
      dead: ["old route"],
      promising: ["generalized Paley"],
      untried: ["multiplier symmetry"],
      nextAction: "verify the next construction family",
      doNotRepeat: ["naive annealing"],
      promisingAdditions: ["Epoch families"],
      doNotRepeatAdditions: ["stale parameter"],
    });
    expect((await get(app, jwt, `/resumptions/${resumption.id}`)).nextAction).toContain("verify");

    const attackPlan = await post(app, jwt, "/attack-plans", {
      problemId: problem.id,
      status: "IN_PROGRESS",
      goal: "Find an explicit construction algorithm",
      basis: { coreReduction: "codegree" },
      plannedGates: [{ id: "gate:GT-CMP-001", tool: "TL:CAS", producesEvidence: "E:CMP" }],
      doNotRepeat: ["ordinary circulant"],
      executed: ["A1"],
    });
    expect((await get(app, jwt, `/attack-plans/${attackPlan.id}`)).status).toBe("IN_PROGRESS");

    const reviewPatch = await post(app, jwt, "/review-patches", {
      problemId: problem.id,
      status: "APPLIED",
      keepProblemVerdict: "V:OPN",
      note: "verdict unchanged",
      appliedAt: iso,
    });
    expect((await get(app, jwt, `/review-patches/${reviewPatch.id}`)).keepProblemVerdict).toBe("V:OPN");

    const toolingUpdate = await post(app, jwt, "/tooling-updates", {
      problemId: problem.id,
      status: "APPLIED",
      keepProblemVerdict: "V:OPN",
      appliedAt: iso,
      addedByAgentId: agent.id,
      artifact: "work:book-ramsey-toolkit",
      note: "Built verifier-first tooling.",
      producedEvidence: ["E:COD", "E:CMP"],
    });
    expect((await get(app, jwt, `/tooling-updates/${toolingUpdate.id}`)).addedByAgentId).toBe(agent.id);

    const archived = await post(app, jwt, "/archived-records", {
      problemId: problem.id,
      fromCollection: "facts",
      originalId: "fact:conference-regime",
      reason: "obsolete parameter",
      supersededAt: iso,
      record: { id: "fact:conference-regime", problemId: problem.id, statement: "old fact" },
    });
    expect((await get(app, jwt, `/archived-records/${archived.id}`)).record).toMatchObject({
      id: "fact:conference-regime",
    });
  });
});
