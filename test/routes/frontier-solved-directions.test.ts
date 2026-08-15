// Regression for ADR-0030, reproducing the session that surfaced it: three
// constructions, three directions, three trials, every outcome TO:SOL — and a
// frontier that reported all three as FR:UNT, the same status as never having
// tried. Three defects with one signature:
//
//   1. `trialToFrontierStatus` had no case for TO:SOL (nor TO:DEF), so both
//      fell through to a default that meant "never attempted".
//   2. `deriveFrontier` matched `trials.discharges` — a STRICT FK to
//      directions(directionId) — against CONSTRUCTION ids, so an outcome only
//      reached the frontier when an author gave a direction its construction's
//      id. That coincidence is what made the reported session even partly work.
//   3. `directions.status` is authored and moved only by watches, shadowing a
//      frontier the records already imply.
//
// Exercised through the real HTTP stack so the DB enum, the Zod schemas, the
// derivation and the OpenAPI response travel together.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  return { app, jwt };
}

const post = async (app: Awaited<ReturnType<typeof ctx>>["app"], jwt: string, url: string, payload: unknown) => {
  const res = await app.inject({ method: "POST", url, headers: auth(jwt), payload });
  expect(res.statusCode, `${url}: ${res.body}`).toBe(201);
  return res.json();
};

/** A minimal well-formed executed trial; `outcome` and `discharges` vary. */
const trialPayload = (problemId: string, agentId: string, discharges: string, outcome: string) => ({
  problemId,
  agentId,
  discharges,
  outcome,
  timestamp: "2026-08-15T00:00:00.000Z",
  strategy: {
    type: "ST:CON",
    description: "construct the object directly",
    basis: "SB:DRV",
    novelty: "NV:NEW",
  },
  execution: {
    stepsCompleted: 1,
    stepsTotal: 1,
    haltedReason: "HR:CMP",
    steps: [{ index: 0, action: "construct", status: "VRF", evidence: "E:PRF" }],
  },
});

async function seedProblem(app: Awaited<ReturnType<typeof ctx>>["app"], jwt: string) {
  const problem = await post(app, jwt, "/problems", {
    title: "solved-direction frontier",
    domain: "combinatorics",
    target: "does a solve read as solved?",
  });
  const agent = await post(app, jwt, "/agents", { type: "ai_model", name: "test-agent", model: "test" });
  return { problemId: problem.id as string, agentId: agent.id as string };
}

describe("ADR-0030: a solved direction reads as solved, not as untried", () => {
  it("derives FR:SOL for every construction whose direction a trial solved", async () => {
    const { app, jwt } = await ctx();
    const { problemId, agentId } = await seedProblem(app, jwt);

    // Deliberately name directions UNLIKE their constructions: this is the
    // normal case, and the one where every outcome used to vanish.
    for (const [construction, direction] of [
      ["existence", "D-existence"],
      ["bound", "D-bound"],
      ["reduction", "D-reduction"],
    ]) {
      const cons = await post(app, jwt, "/constructions", {
        problemId,
        name: construction,
        inputSpec: "n",
        outputSpec: "object",
        method: "direct",
        coverage: "all n",
      });
      await post(app, jwt, "/directions", {
        problemId,
        directionId: direction,
        constructionId: cons.id,
        status: "FR:UNT",
        label: construction,
      });
      await post(app, jwt, "/trials", trialPayload(problemId, agentId, direction, "TO:SOL"));
    }

    const res = await app.inject({ method: "GET", url: `/problems/${problemId}/frontier`, headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(200);
    const { frontier, directionFrontier } = res.json();

    expect(frontier).toHaveLength(3);
    expect(frontier.every((e: { status: string }) => e.status === "FR:SOL")).toBe(true);
    // Each entry names the trial that discharged it — the linkage the reporter
    // confirmed was intact, now carrying a status that reflects it.
    expect(frontier.every((e: { basis: string[] }) => e.basis.length === 1)).toBe(true);
    expect(frontier.some((e: { status: string }) => e.status === "FR:UNT")).toBe(false);

    // The authored column still says FR:UNT; the derivation says FR:SOL, and
    // the response names the disagreement instead of silently picking one.
    expect(directionFrontier).toHaveLength(3);
    for (const entry of directionFrontier) {
      expect(entry).toMatchObject({ status: "FR:SOL", storedStatus: "FR:UNT", drift: true });
    }
  });

  it("no longer drops an exclusion whose direction id differs from its construction id", async () => {
    // The widest-blast-radius half of the defect: a DEAD route reading untried.
    const { app, jwt } = await ctx();
    const { problemId, agentId } = await seedProblem(app, jwt);

    const cons = await post(app, jwt, "/constructions", {
      problemId,
      name: "greedy",
      inputSpec: "n",
      outputSpec: "object",
      method: "greedy",
      coverage: "small n",
    });
    await post(app, jwt, "/directions", {
      problemId,
      directionId: "D-greedy",
      constructionId: cons.id,
      status: "FR:UNT",
      label: "greedy",
    });
    await post(app, jwt, "/trials", trialPayload(problemId, agentId, "D-greedy", "TO:EXC"));

    const res = await app.inject({ method: "GET", url: `/problems/${problemId}/frontier`, headers: auth(jwt) });
    const { frontier } = res.json();
    expect(frontier[0].status).toBe("FR:DED");
    expect(frontier[0].basis).toHaveLength(1);
  });

  it("keeps a deferred direction viable, as TRAIL RULE TO-5 requires", async () => {
    const { app, jwt } = await ctx();
    const { problemId, agentId } = await seedProblem(app, jwt);

    const cons = await post(app, jwt, "/constructions", {
      problemId,
      name: "algebraic",
      inputSpec: "n",
      outputSpec: "object",
      method: "group actions",
      coverage: "prime n",
    });
    await post(app, jwt, "/directions", {
      problemId,
      directionId: "D-algebraic",
      constructionId: cons.id,
      status: "FR:UNT",
      label: "algebraic",
    });
    await post(app, jwt, "/trials", trialPayload(problemId, agentId, "D-algebraic", "TO:DEF"));

    const res = await app.inject({ method: "GET", url: `/problems/${problemId}/frontier`, headers: auth(jwt) });
    expect(res.json().frontier[0].status).toBe("FR:VIA");
  });

  it("reads a recorded failure mode off the trial and maps it, not the bare outcome", async () => {
    // FM:CPX is the "sound route, merely expensive" case: viable, NOT blocked.
    // Exercises the failureMode extraction on the route as well as the mapping.
    const { app, jwt } = await ctx();
    const { problemId, agentId } = await seedProblem(app, jwt);

    const cons = await post(app, jwt, "/constructions", {
      problemId,
      name: "SAT encoding",
      inputSpec: "n",
      outputSpec: "assignment",
      method: "encode and solve",
      coverage: "small n",
    });
    await post(app, jwt, "/directions", {
      problemId,
      directionId: "D-sat",
      constructionId: cons.id,
      status: "FR:UNT",
      label: "SAT encoding",
    });
    await post(app, jwt, "/trials", {
      ...trialPayload(problemId, agentId, "D-sat", "TO:FAL"),
      failureMode: { code: "FM:CPX", detail: "search space too large", fault: "Neither" },
      insights: [
        {
          id: "I-1",
          type: "IN:BND",
          scope: "IS:LOC",
          statement: "unsymmetrized search is infeasible past n=64",
          confidence: "E:CMP",
          actionable: true,
        },
      ],
    });

    const res = await app.inject({ method: "GET", url: `/problems/${problemId}/frontier`, headers: auth(jwt) });
    expect(res.json().frontier[0].status).toBe("FR:VIA");
    expect(res.json().directionFrontier[0]).toMatchObject({ status: "FR:VIA", storedStatus: "FR:UNT", drift: true });
  });

  it("persists FR:SOL through the frontier_status enum on a direction row", async () => {
    // The DB enum has to carry the new value, not just the domain constant.
    const { app, jwt } = await ctx();
    const { problemId } = await seedProblem(app, jwt);
    const direction = await post(app, jwt, "/directions", {
      problemId,
      directionId: "D-done",
      status: "FR:SOL",
      label: "already discharged",
    });
    expect(direction.status).toBe("FR:SOL");
  });

  it("refuses a direction that names a construction from another problem", async () => {
    // The new edge is STRICT and problem-scoped, like every other FRAME
    // reference: it may not reach across problems.
    const { app, jwt } = await ctx();
    const { problemId } = await seedProblem(app, jwt);
    const other = await post(app, jwt, "/problems", { title: "elsewhere", domain: "combinatorics", target: "other" });
    const foreign = await post(app, jwt, "/constructions", {
      problemId: other.id,
      name: "foreign",
      inputSpec: "n",
      outputSpec: "object",
      method: "direct",
      coverage: "all",
    });

    const res = await app.inject({
      method: "POST",
      url: "/directions",
      headers: auth(jwt),
      payload: { problemId, directionId: "D-x", constructionId: foreign.id, status: "FR:UNT", label: "x" },
    });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().code).toBe("ER:REF");
  });
});
