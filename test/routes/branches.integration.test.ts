// Integration tests covering the remaining handler branches the reachability
// tests skip: idempotency replay/conflict and schema-validation rejection on
// every create command, query not-found / empty-list paths, and the
// ResolveQuestion If-Match optimistic-concurrency branch. All assertions read
// the HTTP outcome (PALS's LAW).
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const problem = (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "T", domain: "d", target: "t" } })).json();
  return { app, jwt, problem };
}

describe("create-command idempotency + validation", () => {
  it("CreateProblem: replay returns cached 201; body change → 409; bad body → 422", async () => {
    const { app, jwt } = await ctx("idem-problem");
    const headers = { ...auth(jwt), "idempotency-key": "k-problem" };
    const payload = { title: "T", domain: "d", target: "t" };
    const first = await app.inject({ method: "POST", url: "/problems", headers, payload });
    expect(first.statusCode, first.body).toBe(201);
    const replay = await app.inject({ method: "POST", url: "/problems", headers, payload });
    expect(replay.json().id).toBe(first.json().id);
    const conflict = await app.inject({ method: "POST", url: "/problems", headers, payload: { ...payload, title: "X" } });
    expect(conflict.statusCode, conflict.body).toBe(409);
    const bad = await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: {} });
    expect(bad.statusCode, bad.body).toBe(422);
  });

  it("CreateStudio: replay cached, conflict, and validation", async () => {
    const { app, jwt, problem } = await ctx("idem-studio");
    const headers = { ...auth(jwt), "idempotency-key": "k-studio" };
    const payload = { problemId: problem.id, name: "S", goal: "g" };
    expect((await app.inject({ method: "POST", url: "/studios", headers, payload })).statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: "/studios", headers, payload })).statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: "/studios", headers, payload: { ...payload, name: "Z" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: "/studios", headers: auth(jwt), payload: {} })).statusCode).toBe(422);
  });

  it("CreateFact: replay cached, conflict, and validation", async () => {
    const { app, jwt, problem } = await ctx("idem-fact");
    const headers = { ...auth(jwt), "idempotency-key": "k-fact" };
    const payload = { problemId: problem.id, kind: "given", statement: "S", domainContext: "dc" };
    expect((await app.inject({ method: "POST", url: "/facts", headers, payload })).statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: "/facts", headers, payload })).statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: "/facts", headers, payload: { ...payload, statement: "Z" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: "/facts", headers: auth(jwt), payload: { problemId: problem.id } })).statusCode).toBe(422);
  });

  it("CreateSource: replay cached, conflict, and validation", async () => {
    const { app, jwt, problem } = await ctx("idem-source");
    const headers = { ...auth(jwt), "idempotency-key": "k-source" };
    const payload = { problemId: problem.id, kind: "peer_reviewed_paper", citation: "C", reliability: "authoritative" };
    expect((await app.inject({ method: "POST", url: "/sources", headers, payload })).statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: "/sources", headers, payload })).statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: "/sources", headers, payload: { ...payload, citation: "Z" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: "/sources", headers: auth(jwt), payload: { problemId: problem.id } })).statusCode).toBe(422);
  });

  it("AskQuestion: replay cached, conflict, and validation", async () => {
    const { app, jwt, problem } = await ctx("idem-question");
    const headers = { ...auth(jwt), "idempotency-key": "k-question" };
    const payload = { problemId: problem.id, question: "Q?", priority: "high" };
    expect((await app.inject({ method: "POST", url: "/questions", headers, payload })).statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: "/questions", headers, payload })).statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: "/questions", headers, payload: { ...payload, question: "Z?" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: "/questions", headers: auth(jwt), payload: {} })).statusCode).toBe(422);
  });

  it("CommitSession: idempotent replay over a real studio", async () => {
    const { app, jwt, problem } = await ctx("idem-commit");
    const studio = (await app.inject({ method: "POST", url: "/studios", headers: auth(jwt), payload: { problemId: problem.id, name: "S", goal: "g" } })).json();
    const headers = { ...auth(jwt), "idempotency-key": "k-commit" };
    const payload = { studioId: studio.id, sessionFile: "run.json" };
    const first = await app.inject({ method: "POST", url: `/studios/${studio.id}/sessions`, headers, payload });
    expect(first.statusCode, first.body).toBe(201);
    const replay = await app.inject({ method: "POST", url: `/studios/${studio.id}/sessions`, headers, payload });
    expect(replay.statusCode, replay.body).toBe(201);
    const conflict = await app.inject({ method: "POST", url: `/studios/${studio.id}/sessions`, headers, payload: { ...payload, sessionFile: "other.json" } });
    expect(conflict.statusCode, conflict.body).toBe(409);
  });
});

describe("ResolveQuestion branches", () => {
  it("404 when the question does not exist", async () => {
    const { app, jwt } = await ctx("rq-404");
    const res = await app.inject({ method: "POST", url: "/questions/nope/resolve", headers: auth(jwt), payload: { questionId: "nope" } });
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().title).toBe("not_found");
  });

  it("409 version_conflict on a stale If-Match", async () => {
    const { app, jwt, problem } = await ctx("rq-ifmatch");
    const q = (await app.inject({ method: "POST", url: "/questions", headers: auth(jwt), payload: { problemId: problem.id, question: "Q?", priority: "high" } })).json();
    const res = await app.inject({
      method: "POST",
      url: `/questions/${q.id}/resolve`,
      headers: { ...auth(jwt), "if-match": "99" },
      payload: { questionId: q.id },
    });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().title).toBe("version_conflict");
  });

  it("resolves with a matching If-Match (200)", async () => {
    const { app, jwt, problem } = await ctx("rq-ok");
    const q = (await app.inject({ method: "POST", url: "/questions", headers: auth(jwt), payload: { problemId: problem.id, question: "Q?", priority: "high" } })).json();
    const res = await app.inject({
      method: "POST",
      url: `/questions/${q.id}/resolve`,
      headers: { ...auth(jwt), "if-match": String(q.version) },
      payload: { questionId: q.id },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe("resolved");
  });
});

describe("query not-found + empty-list branches", () => {
  it("GET /claims/:id 404 for an unknown claim", async () => {
    const { app, jwt } = await ctx("q-claim-404");
    const res = await app.inject({ method: "GET", url: "/claims/does-not-exist", headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().title).toBe("not_found");
  });

  it("GET /problems/:id 404 for an unknown problem", async () => {
    const { app, jwt } = await ctx("q-problem-404");
    const res = await app.inject({ method: "GET", url: "/problems/does-not-exist", headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().title).toBe("not_found");
  });

  it.each([
    ["claims", "/problems/no-problem/claims"],
    ["studios", "/problems/no-problem/studios"],
    ["facts", "/problems/no-problem/facts"],
    ["sources", "/problems/no-problem/sources"],
  ])("GET list of %s for an unknown problem returns an empty page", async (_name, url) => {
    const { app, jwt } = await ctx("q-list-" + _name);
    const res = await app.inject({ method: "GET", url, headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ items: [], nextCursor: null });
  });

  it("GET /problems/:id with a viewer role is authorized (read predicate admits viewer)", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const viewerJwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "viewer", roles: ["viewer"], sub: "viewer-read" });
    const res = await app.inject({ method: "GET", url: "/problems/whatever", headers: auth(viewerJwt) });
    // viewer passes authorization; the row simply doesn't exist → 404 (not 403)
    expect(res.statusCode, res.body).toBe(404);
  });
});

describe("frontier route branches", () => {
  it("returns 404 for an unknown problem frontier", async () => {
    const { app, jwt } = await ctx("frontier-404");
    const res = await app.inject({ method: "GET", url: "/problems/no-problem/frontier", headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().title).toBe("not_found");
  });

  it("derives frontier entries when optional trial failure metadata is absent", async () => {
    const { app, jwt, problem } = await ctx("frontier-fallbacks");
    const construction = (
      await app.inject({
        method: "POST",
        url: "/constructions",
        headers: auth(jwt),
        payload: {
          problemId: problem.id,
          name: "Open construction",
          inputSpec: "seed",
          outputSpec: "candidate",
          method: "search",
          coverage: "n=668",
        },
      })
    ).json();
    const frameSession = (
      await app.inject({
        method: "POST",
        url: "/frame-sessions",
        headers: auth(jwt),
        payload: {
          problemId: problem.id,
          agentId: "agent-1",
          formalizationLevel: "FL-2",
          startedAt: "2026-01-01T00:00:00.000Z",
        },
      })
    ).json();
    const direction = await app.inject({
      method: "POST",
      url: "/directions",
      headers: auth(jwt),
      payload: {
        problemId: problem.id,
        directionId: construction.id,
        status: "FR:PRM",
        label: "Open construction",
      },
    });
    expect(direction.statusCode, direction.body).toBe(201);
    const trial = await app.inject({
      method: "POST",
      url: "/trials",
      headers: auth(jwt),
      payload: {
        problemId: problem.id,
        frameSessionId: frameSession.id,
        agentId: "agent-1",
        timestamp: "2026-01-01T00:00:00.000Z",
        discharges: construction.id,
        strategy: {
          type: "ST:SEA",
          description: "search without failure-mode metadata",
          basis: "SB:HEU",
          novelty: "NV:NEW",
        },
        execution: {
          stepsCompleted: 1,
          stepsTotal: 1,
          haltedReason: "HR:CMP",
          steps: [{ index: 0, action: "enumerate", status: "DRV", evidence: "E:CMP" }],
        },
        outcome: "TO:PAR",
      },
    });
    expect(trial.statusCode, trial.body).toBe(201);

    const frontier = await app.inject({ method: "GET", url: `/problems/${problem.id}/frontier`, headers: auth(jwt) });
    expect(frontier.statusCode, frontier.body).toBe(200);
    expect(frontier.json().frontier).toContainEqual({
      strategy: construction.id,
      status: "FR:PRM",
      basis: [trial.json().id],
      priority: null,
      note: "Open construction",
    });
  });
});
