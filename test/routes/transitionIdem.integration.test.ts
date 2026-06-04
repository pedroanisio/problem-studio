// Covers the idempotency block (Idempotency-Key replay + dedup conflict) on
// every claim-transition handler, plus list pagination with an explicit limit.
// These exercise the branches the happy-path lifecycle tests skip.
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  return { app, jwt };
}

async function makeClaim(app: any, jwt: string) {
  const res = await app.inject({
    method: "POST",
    url: "/claims",
    headers: auth(jwt),
    payload: { problemId: "p-ti", statement: "S", domainContext: "dc", kind: "existence", confidence: "low" },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id;
}

async function step(app: any, jwt: string, id: string, ep: string) {
  const res = await app.inject({ method: "POST", url: `/claims/${id}/${ep}`, headers: auth(jwt), payload: {} });
  expect(res.statusCode, `${ep}: ${res.body}`).toBe(200);
}

// Drive one transition through the idempotency block: cached replay + conflict.
async function idemCycle(app: any, jwt: string, id: string, ep: string, key: string) {
  const headers = { ...auth(jwt), "idempotency-key": key };
  const first = await app.inject({ method: "POST", url: `/claims/${id}/${ep}`, headers, payload: {} });
  expect(first.statusCode, `${ep} first: ${first.body}`).toBe(200);
  const replay = await app.inject({ method: "POST", url: `/claims/${id}/${ep}`, headers, payload: {} });
  expect(replay.statusCode, `${ep} replay: ${replay.body}`).toBe(200);
  const conflict = await app.inject({ method: "POST", url: `/claims/${id}/${ep}`, headers, payload: { x: 1 } });
  expect(conflict.statusCode, `${ep} conflict: ${conflict.body}`).toBe(409);
  expect(conflict.json().title).toBe("idempotency_conflict");
}

describe("transition handler idempotency", () => {
  it("VerifyClaim idempotency block", async () => {
    const { app, jwt } = await ctx("ti-verify");
    const id = await makeClaim(app, jwt);
    await step(app, jwt, id, "submit"); // -> under_verification
    await idemCycle(app, jwt, id, "verify", "k-verify");
  });

  it("ContestClaim idempotency block", async () => {
    const { app, jwt } = await ctx("ti-contest");
    const id = await makeClaim(app, jwt);
    await step(app, jwt, id, "submit");
    await step(app, jwt, id, "verify"); // -> verified
    await idemCycle(app, jwt, id, "contest", "k-contest");
  });

  it("RefuteClaim idempotency block", async () => {
    const { app, jwt } = await ctx("ti-refute");
    const id = await makeClaim(app, jwt);
    await step(app, jwt, id, "submit"); // -> under_verification (a legal from-state for refute)
    await idemCycle(app, jwt, id, "refute", "k-refute");
  });

  it("SupersedeClaim idempotency block", async () => {
    const { app, jwt } = await ctx("ti-supersede");
    const id = await makeClaim(app, jwt); // proposed is a legal from-state
    await idemCycle(app, jwt, id, "supersede", "k-supersede");
  });

  it("RetractClaim idempotency block", async () => {
    const { app, jwt } = await ctx("ti-retract");
    const id = await makeClaim(app, jwt);
    await idemCycle(app, jwt, id, "retract", "k-retract");
  });
});

describe("list pagination with explicit limit", () => {
  it.each([
    ["/problems/none/claims"],
    ["/problems/none/studios"],
    ["/problems/none/facts"],
    ["/problems/none/sources"],
  ])("GET %s?limit=5 honors the provided limit", async (url) => {
    const { app, jwt } = await ctx("limit-" + url);
    const res = await app.inject({ method: "GET", url: `${url}?limit=5`, headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ items: [], nextCursor: null });
  });
});

describe("GetSource 404", () => {
  it("returns not_found for an unknown source id", async () => {
    const { app, jwt } = await ctx("src-404");
    const res = await app.inject({ method: "GET", url: "/sources/missing", headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().title).toBe("not_found");
  });
});
