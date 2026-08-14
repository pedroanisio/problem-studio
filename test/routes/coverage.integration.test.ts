// Integration tests that drive the generated handlers through real HTTP to
// cover the failure and idempotency branches the thin reachability tests skip:
//   - 401 (no credentials), 403 (role denied), 422 (validation)
//   - Idempotency-Key replay (cached 200/201) and dedup conflict (409)
//   - the claim lifecycle success transitions (submit/verify/contest/refute/
//     supersede/retract) and their path/body id-mismatch guard
//   - /readyz dependency probe and the catch-all 404 envelope
//
// Every assertion reads the observable HTTP outcome — no internal state is
// assumed (PALS's LAW).
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function jwtFor(role: string, sub: string, roles?: string[]) {
  const { signTestJwt } = await getRouteHarness();
  return signTestJwt({ tenant_id: "test-tenant_id", role, roles: roles ?? [role], sub });
}

async function jwtWithoutTenant(role: string, sub: string, roles?: string[]) {
  const { signTestJwt } = await getRouteHarness();
  return signTestJwt({ tenant_id: undefined, role, roles: roles ?? [role], sub });
}

describe("auth + authorization failure branches", () => {
  it("returns 401 when no credentials are presented", async () => {
    const { app } = await getRouteHarness();
    const res = await app.inject({
      method: "POST",
      url: "/claims",
      headers: { "x-tenant": "tenant-A" },
      payload: { problemId: "p", statement: "s", domainContext: "d", kind: "existence", confidence: "low" },
    });
    expect(res.statusCode, res.body).toBe(401);
    expect(res.json().title).toBe("unauthorized");
  });

  it("returns 403 when the role predicate denies the caller (viewer proposing a claim)", async () => {
    const { app } = await getRouteHarness();
    const jwt = await jwtFor("viewer", "viewer-1", ["viewer"]);
    const res = await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: { problemId: "p", statement: "s", domainContext: "d", kind: "existence", confidence: "low" },
    });
    expect(res.statusCode, res.body).toBe(403);
    expect(res.json().title).toBe("forbidden");
  });

  it("returns 422 when the command body fails schema validation", async () => {
    const { app } = await getRouteHarness();
    const jwt = await jwtFor("researcher", "val-1");
    const res = await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: { problemId: "p" }, // missing required fields
    });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().title).toBe("validation_failed");
  });

  it("fails closed when an authenticated credential has no tenant claim", async () => {
    const { app } = await getRouteHarness();
    const jwt = await jwtWithoutTenant("researcher", "missing-tenant");
    const res = await app.inject({
      method: "POST",
      url: "/claims",
      headers: { authorization: "Bearer " + jwt },
      payload: { problemId: "p", agentId: "agent-1", statement: "s", domainContext: "d", kind: "empirical", falsifier: "a concrete counterexample would refute this" },
    });
    expect(res.statusCode, res.body).toBe(401);
    expect(res.json()).toMatchObject({
      title: "unauthorized",
      code: "ER:AUTH",
    });
  });
});

describe("Idempotency-Key on a create (ProposeClaim)", () => {
  it("replays the cached 201 for a repeated key+body and 409s on a body change", async () => {
    const { app } = await getRouteHarness();
    const jwt = await jwtFor("researcher", "idem-create");
    const headers = { ...auth(jwt), "idempotency-key": "key-create-1" };
    const problem = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(jwt),
      payload: { title: "Idempotency parent", domain: "d", target: "t" },
    });
    expect(problem.statusCode, problem.body).toBe(201);
    const payload = { problemId: problem.json().id, agentId: "agent-1", statement: "S", domainContext: "dc", kind: "empirical", falsifier: "a concrete counterexample would refute this", confidenceLevel: "low" };

    const first = await app.inject({ method: "POST", url: "/claims", headers, payload });
    expect(first.statusCode, first.body).toBe(201);

    const replay = await app.inject({ method: "POST", url: "/claims", headers, payload });
    expect(replay.statusCode, replay.body).toBe(201);
    expect(replay.json().id).toBe(first.json().id); // same cached outcome

    const conflict = await app.inject({
      method: "POST",
      url: "/claims",
      headers,
      payload: { ...payload, statement: "DIFFERENT" },
    });
    expect(conflict.statusCode, conflict.body).toBe(409);
    expect(conflict.json().title).toBe("idempotency_conflict");
  });
});

// The spec claim-lifecycle transition endpoints (/claims/:id/{submit,verify,
// contest,refute,supersede,retract}) were removed in the frame_core
// reconciliation: their state vocabulary (proposed/under_verification/verified/
// contested/retracted) does not exist under frame_core. Claim state is now the
// `lifecycle_status` column (asserted/assumed/proven/refuted/superseded),
// changed via PATCH /claims/:id (CRUD). The transition success/idempotency/
// id-mismatch tests that exercised those endpoints were removed with them.

describe("operational endpoints", () => {
  it("/readyz reports dependency checks", async () => {
    const { app } = await getRouteHarness();
    const res = await app.inject({ method: "GET", url: "/readyz" });
    expect([200, 503]).toContain(res.statusCode);
    expect(res.json()).toHaveProperty("checks");
  });

  it("/healthz is unconditionally ok", async () => {
    const { app } = await getRouteHarness();
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it("an unknown route returns the problem+json 404 envelope", async () => {
    const { app } = await getRouteHarness();
    const res = await app.inject({ method: "GET", url: "/no/such/route" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.json().title).toBe("not_found");
  });

  it("/metrics serves Prometheus exposition text", async () => {
    const { app } = await getRouteHarness();
    const res = await app.inject({ method: "GET", url: "/metrics" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("http_requests_total");
  });
});
