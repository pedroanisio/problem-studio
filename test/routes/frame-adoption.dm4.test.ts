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

async function post(app: any, jwt: string, url: string, payload: Record<string, unknown>) {
  const res = await app.inject({ method: "POST", url, headers: auth(jwt), payload });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe("FRAME DM-4 structural frontier", () => {
  it("derives frontier entries from structural knowledge instead of authored frontier rows", async () => {
    const { app, jwt } = await ctx();
    const problem = await post(app, jwt, "/problems", {
      title: "H(668)",
      domain: "combinatorics",
      target: "Hadamard matrix H(668)",
    });
    const blocked = await post(app, jwt, "/constructions", {
      problemId: problem.id,
      name: "Williamson lift",
      inputSpec: "orders divisible by 4",
      outputSpec: "Hadamard candidates",
      method: "compose circulant blocks",
      coverage: "n=4k",
    });
    const untried = await post(app, jwt, "/constructions", {
      problemId: problem.id,
      name: "Search extension",
      inputSpec: "seed design",
      outputSpec: "complete matrix",
      method: "bounded enumeration",
      coverage: "n=668",
    });
    const obstruction = await post(app, jwt, "/obstructions", {
      problemId: problem.id,
      kind: "Combinatorial",
      description: "Williamson parameters fail for 668.",
      formalStatement: "no compatible Williamson parameter family at n=668",
      severity: "Blocking",
      blocks: [blocked.id],
    });

    const frontier = await app.inject({
      method: "GET",
      url: `/problems/${problem.id}/frontier`,
      headers: auth(jwt),
    });
    expect(frontier.statusCode, frontier.body).toBe(200);
    expect(frontier.json()).toEqual({
      problemId: problem.id,
      frontier: expect.arrayContaining([
        { strategy: blocked.id, status: "FR:DED", basis: [obstruction.id], priority: null, note: "Williamson lift" },
        { strategy: untried.id, status: "FR:UNT", basis: [], priority: null, note: "Search extension" },
      ]),
      // ADR-0030: the derived direction frontier travels with the construction
      // frontier. This problem authored no directions, so it is empty — and
      // empty is the honest answer, not an omitted key.
      directionFrontier: [],
    });
  });
});
