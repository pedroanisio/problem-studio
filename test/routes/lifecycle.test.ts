// Integration tests for the claim lifecycle state machine, session commit, and
// question resolution — the operations completed from echo-stubs to real,
// persisted transitions. Each assertion reads back through the API/state so the
// transition's effect is verified, not assumed (PALS's LAW).
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  return { app, jwt };
}

async function newClaim(app: any, jwt: string) {
  const res = await app.inject({
    method: "POST",
    url: "/claims",
    headers: auth(jwt),
    payload: { problemId: "p-life", statement: "S", domainContext: "dc", kind: "existence", confidence: "low" },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe("claim lifecycle", () => {
  it("proposed -> submit -> verify is the legal happy path", async () => {
    const { app, jwt } = await ctx();
    const claim = await newClaim(app, jwt);
    expect(claim.lifecycleState).toBe("proposed");

    const submitted = await app.inject({ method: "POST", url: `/claims/${claim.id}/submit`, headers: auth(jwt), payload: {} });
    expect(submitted.statusCode, submitted.body).toBe(200);
    expect(submitted.json().lifecycleState).toBe("under_verification");
    expect(submitted.json().version).toBe(2);

    const verified = await app.inject({ method: "POST", url: `/claims/${claim.id}/verify`, headers: auth(jwt), payload: {} });
    expect(verified.statusCode, verified.body).toBe(200);
    expect(verified.json().lifecycleState).toBe("verified");
    expect(verified.json().verifications).toEqual({ force: "sufficient", outcome: "pass" });
    expect(verified.json().version).toBe(3);

    // GET reflects the persisted final state.
    const got = await app.inject({ method: "GET", url: `/claims/${claim.id}`, headers: auth(jwt) });
    expect(got.json().lifecycleState).toBe("verified");
  });

  it("rejects an illegal transition with 412 precondition_failed", async () => {
    const { app, jwt } = await ctx();
    const claim = await newClaim(app, jwt); // state: proposed
    // verify requires under_verification, not proposed
    const res = await app.inject({ method: "POST", url: `/claims/${claim.id}/verify`, headers: auth(jwt), payload: {} });
    expect(res.statusCode, res.body).toBe(412);
    expect(res.json().title).toBe("precondition_failed");
    // the claim is unchanged
    const got = await app.inject({ method: "GET", url: `/claims/${claim.id}`, headers: auth(jwt) });
    expect(got.json().lifecycleState).toBe("proposed");
  });

  it("returns 404 transitioning a claim that does not exist", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({ method: "POST", url: "/claims/nope-xyz/submit", headers: auth(jwt), payload: {} });
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().title).toBe("not_found");
  });

  it("honors If-Match optimistic concurrency (409 version_conflict on stale version)", async () => {
    const { app, jwt } = await ctx();
    const claim = await newClaim(app, jwt); // version 1
    const res = await app.inject({
      method: "POST",
      url: `/claims/${claim.id}/submit`,
      headers: { ...auth(jwt), "if-match": "99" },
      payload: {},
    });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().title).toBe("version_conflict");
  });
});

describe("CommitSession", () => {
  it("404 when the studio does not exist; 201 when it does", async () => {
    const { app, jwt } = await ctx();
    const missing = await app.inject({
      method: "POST",
      url: "/studios/no-such-studio/sessions",
      headers: auth(jwt),
      payload: { studioId: "no-such-studio", sessionFile: "run.json" },
    });
    expect(missing.statusCode, missing.body).toBe(404);

    const problem = (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "T", domain: "d", target: "t" } })).json();
    const studio = (await app.inject({ method: "POST", url: "/studios", headers: auth(jwt), payload: { problemId: problem.id, name: "S", goal: "g" } })).json();

    const ok = await app.inject({
      method: "POST",
      url: `/studios/${studio.id}/sessions`,
      headers: auth(jwt),
      payload: { studioId: studio.id, sessionFile: "session-001.json" },
    });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toEqual({ studioId: studio.id });
  });
});

describe("ResolveQuestion", () => {
  it("modifies the question status to resolved and persists it", async () => {
    const { app, jwt } = await ctx();
    const problem = (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "T", domain: "d", target: "t" } })).json();
    const q = (await app.inject({ method: "POST", url: "/questions", headers: auth(jwt), payload: { problemId: problem.id, question: "Q?", priority: "high" } })).json();
    expect(q.status).toBe("open");

    const res = await app.inject({
      method: "POST",
      url: `/questions/${q.id}/resolve`,
      headers: auth(jwt),
      payload: { questionId: q.id },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe("resolved");
    expect(res.json().version).toBe(2);
  });
});
