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

describe("FRAME DM-6 monitor and source integrity", () => {
  it("persists peer-review source status, four-value facts, and strong monitor observations only", async () => {
    const { app, jwt } = await ctx();
    const problem = await post(app, jwt, "/problems", { title: "H(668)", domain: "combinatorics", target: "H(668)" });
    const work = await post(app, jwt, "/works", {
      kind: "preprint",
      title: "A proposed H(668) construction",
      authorsFreeText: ["Researcher"],
      year: 2026,
      peerReview: "preprint",
    });
    expect(work.peerReview).toBe("preprint");

    const fact = await post(app, jwt, "/facts", {
      problemId: problem.id,
      statement: "A preprint reports a candidate construction.",
      domainContext: "Hadamard search",
      kind: "given",
      epistemicCategory: "empirical",
      provisional: true,
    });
    expect(fact.kind).toBe("given");
    expect(fact.epistemicCategory).toBe("empirical");
    expect(fact.provisional).toBe(true);

    const derived = await post(app, jwt, "/facts", {
      problemId: problem.id,
      statement: "The candidate implies a reduced search frontier.",
      domainContext: "Hadamard search",
      kind: "derived",
      derivedFromFactIds: [fact.id],
    });
    expect(derived.derivedFromFactIds).toEqual([fact.id]);

    const watch = await post(app, jwt, "/watch-conditions", {
      problemId: problem.id,
      watching: "peer review status for the reported construction",
      triggerKind: "peer-review",
      effect: "confirms-fact",
      affects: { factId: fact.id },
      watchSources: ["journal"],
      status: "pending",
    });
    expect(watch.effect).toBe("confirms-fact");
    expect(watch.affects).toEqual({ factId: fact.id });

    const weak = await app.inject({
      method: "POST",
      url: "/observations",
      headers: auth(jwt),
      payload: {
        problemId: problem.id,
        watchId: watch.id,
        statement: "A forum post says the construction was accepted.",
        evidenceType: "E:HEU",
        observedAt: iso,
      },
    });
    expect(weak.statusCode, weak.body).toBe(422);

    const observation = await post(app, jwt, "/observations", {
      problemId: problem.id,
      watchId: watch.id,
      statement: "The peer-reviewed article confirms the construction.",
      evidenceType: "E:REF",
      workId: work.id,
      observedAt: iso,
    });
    expect(observation.watchId).toBe(watch.id);
    expect(observation.evidenceType).toBe("E:REF");
    expect(observation.workId).toBe(work.id);
  });
});
