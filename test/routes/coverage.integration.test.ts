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

async function newClaim(app: any, jwt: string) {
  const res = await app.inject({
    method: "POST",
    url: "/claims",
    headers: auth(jwt),
    payload: { problemId: "p-int", statement: "S", domainContext: "dc", kind: "existence", confidence: "low" },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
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
});

describe("Idempotency-Key on a create (ProposeClaim)", () => {
  it("replays the cached 201 for a repeated key+body and 409s on a body change", async () => {
    const { app } = await getRouteHarness();
    const jwt = await jwtFor("researcher", "idem-create");
    const payload = { problemId: "p-idem", statement: "S", domainContext: "dc", kind: "existence", confidence: "low" };
    const headers = { ...auth(jwt), "idempotency-key": "key-create-1" };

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

describe("claim lifecycle success transitions", () => {
  it("submit -> verify -> contest -> refute each return 200 and persist", async () => {
    const { app } = await getRouteHarness();
    const jwt = await jwtFor("researcher", "chain-1");
    const claim = await newClaim(app, jwt);

    const submit = await app.inject({ method: "POST", url: `/claims/${claim.id}/submit`, headers: auth(jwt), payload: {} });
    expect(submit.statusCode, submit.body).toBe(200);
    expect(submit.json().lifecycleState).toBe("under_verification");

    const verify = await app.inject({ method: "POST", url: `/claims/${claim.id}/verify`, headers: auth(jwt), payload: {} });
    expect(verify.statusCode, verify.body).toBe(200);
    expect(verify.json().lifecycleState).toBe("verified");

    const contest = await app.inject({ method: "POST", url: `/claims/${claim.id}/contest`, headers: auth(jwt), payload: {} });
    expect(contest.statusCode, contest.body).toBe(200);
    expect(contest.json().lifecycleState).toBe("contested");

    const refute = await app.inject({ method: "POST", url: `/claims/${claim.id}/refute`, headers: auth(jwt), payload: {} });
    expect(refute.statusCode, refute.body).toBe(200);
    expect(refute.json().lifecycleState).toBe("refuted");
  });

  it("supersede returns 200 from the proposed state", async () => {
    const { app } = await getRouteHarness();
    const jwt = await jwtFor("researcher", "sup-1");
    const claim = await newClaim(app, jwt);
    const res = await app.inject({ method: "POST", url: `/claims/${claim.id}/supersede`, headers: auth(jwt), payload: {} });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().lifecycleState).toBe("superseded");
  });

  it("retract returns 200 from the proposed state", async () => {
    const { app } = await getRouteHarness();
    const jwt = await jwtFor("researcher", "ret-1");
    const claim = await newClaim(app, jwt);
    const res = await app.inject({ method: "POST", url: `/claims/${claim.id}/retract`, headers: auth(jwt), payload: {} });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().lifecycleState).toBe("retracted");
  });

  it("Idempotency-Key on a transition replays the cached 200 and 409s on a body change", async () => {
    const { app } = await getRouteHarness();
    const jwt = await jwtFor("researcher", "idem-trans");
    const claim = await newClaim(app, jwt);
    const headers = { ...auth(jwt), "idempotency-key": "key-trans-1" };

    const first = await app.inject({ method: "POST", url: `/claims/${claim.id}/submit`, headers, payload: {} });
    expect(first.statusCode, first.body).toBe(200);

    const replay = await app.inject({ method: "POST", url: `/claims/${claim.id}/submit`, headers, payload: {} });
    expect(replay.statusCode, replay.body).toBe(200);

    const conflict = await app.inject({ method: "POST", url: `/claims/${claim.id}/submit`, headers, payload: { x: 1 } });
    expect(conflict.statusCode, conflict.body).toBe(409);
    expect(conflict.json().title).toBe("idempotency_conflict");
  });

  it("rejects a transition whose body id contradicts the path id (422)", async () => {
    const { app } = await getRouteHarness();
    const jwt = await jwtFor("researcher", "mismatch-1");
    const endpoints = ["submit", "verify", "contest", "refute", "supersede", "retract"];
    for (const ep of endpoints) {
      const res = await app.inject({
        method: "POST",
        url: `/claims/path-id-xyz/${ep}`,
        headers: auth(jwt),
        payload: { id: "body-id-different" },
      });
      expect(res.statusCode, `${ep}: ${res.body}`).toBe(422);
      expect(res.json().title).toBe("validation_failed");
    }
  });
});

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
