// Supersession is a first-class field on a proposed-trial, not a separate
// collection. The unified-fixture "supersededProposedTrials" bucket has no
// per-record marker, so the API must carry one; otherwise a superseded
// proposal is indistinguishable from an active one once persisted.
//
// Invariant under test: a proposal is superseded iff `supersededAt` is set.
// `supersededBy` / `supersedeReason` are only meaningful on a superseded
// proposal and require the `supersededAt` marker (cross-field rule).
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

async function createDirection(app: any, jwt: string, problemId: string) {
  const res = await app.inject({
    method: "POST",
    url: "/directions",
    headers: auth(jwt),
    payload: {
      problemId,
      directionId: "D-open-residue",
      status: "FR:UNT",
      label: "Open residue",
    },
  });
  expect(res.statusCode, res.body).toBe(201);
}

function baseProposal(problemId: string, overrides: Record<string, unknown> = {}) {
  return {
    problemId,
    directionId: "D-open-residue",
    label: "Exact SAT for small uncovered n",
    strategyType: "ST:SEA",
    basis: "SB:LIT",
    novelty: "NV:VAR",
    operator: "SBO-4",
    plannedSteps: ["encode codegree conditions as CNF"],
    expectedLeverage: "prunes search",
    risk: "search space may be too large",
    frontier: "FR:UNT",
    ...overrides,
  };
}

describe("proposed-trial supersession", () => {
  it("persists an active proposal with supersededAt = null", async () => {
    const { app, jwt } = await ctx();
    const problem = (
      await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })
    ).json();
    await createDirection(app, jwt, problem.id);

    const res = await app.inject({ method: "POST", url: "/proposed-trials", headers: auth(jwt), payload: baseProposal(problem.id) });
    expect(res.statusCode, res.body).toBe(201);
    const row = res.json();
    expect(row.supersededAt ?? null).toBeNull();
  });

  it("persists a superseded proposal and reads the marker back", async () => {
    const { app, jwt } = await ctx();
    const problem = (
      await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })
    ).json();
    await createDirection(app, jwt, problem.id);

    const res = await app.inject({
      method: "POST",
      url: "/proposed-trials",
      headers: auth(jwt),
      payload: baseProposal(problem.id, {
        label: "Cayley on Z_2 x Z_{2n-1}",
        supersededAt: iso,
        supersededBy: "proposal:PT-010-n100-2block-ip",
        supersedeReason: "generalized by the 2-block circulant, which wins",
      }),
    });
    expect(res.statusCode, res.body).toBe(201);
    const created = res.json();
    expect(created.supersededAt).toBe(iso);
    expect(created.supersededBy).toBe("proposal:PT-010-n100-2block-ip");

    const got = await app.inject({ method: "GET", url: `/proposed-trials/${created.id}`, headers: auth(jwt) });
    expect(got.statusCode).toBe(200);
    expect(got.json().supersededAt).toBe(iso);
  });

  it("rejects supersededBy without the supersededAt marker (422)", async () => {
    const { app, jwt } = await ctx();
    const problem = (
      await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })
    ).json();
    await createDirection(app, jwt, problem.id);

    const res = await app.inject({
      method: "POST",
      url: "/proposed-trials",
      headers: auth(jwt),
      payload: baseProposal(problem.id, { supersededBy: "proposal:PT-010-n100-2block-ip" }),
    });
    expect(res.statusCode).toBe(422);
  });
});
