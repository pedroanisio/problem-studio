// TDD (red) — ADR-0018 self-service identity. The system's posture stays
// delegated-identity (bearer JWTs the middleware already verifies) — what's
// new is that the server can now MINT them for self-registered users:
//   POST /auth/register {email,password,name} -> user + personal tenant
//     (owner membership) + auto-login token. Duplicate email -> 409.
//   POST /auth/login {email,password} -> token. Unknown email and wrong
//     password are INDISTINGUISHABLE (401, same envelope; no enumeration).
//   GET /auth/me -> the authenticated identity (never the password hash).
// The minted token is the standard local bearer: the data plane accepts it
// with role admin/researcher for the personal tenant, so a fresh registrant
// can drive the workbench with zero operator involvement.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

async function harness() {
  const { app } = await getRouteHarness();
  const post = (url: string, payload?: unknown, headers?: Record<string, string>) =>
    app.inject({ method: "POST", url, payload, headers });
  const get = (url: string, headers?: Record<string, string>) => app.inject({ method: "GET", url, headers });
  return { app, post, get };
}

const creds = (sub: string) => ({
  email: `${sub}@example.test`,
  password: "correct horse battery staple",
  name: `User ${sub}`,
});

describe("POST /auth/register", () => {
  it("creates user + personal tenant and returns an auto-login token (never the hash)", async () => {
    const { post } = await harness();
    const res = await post("/auth/register", creds("reg1"));
    expect(res.statusCode, res.body).toBe(201);
    const body = res.json();
    expect(body.user.email).toBe("reg1@example.test");
    expect(body.tenantId).toBeTruthy();
    expect(typeof body.token).toBe("string");
    expect(res.body).not.toContain("password");
    expect(res.body).not.toContain("hash");
  });

  it("the minted token drives the DATA PLANE of the personal tenant immediately", async () => {
    const { post } = await harness();
    const { token, tenantId } = (await post("/auth/register", creds("reg2"))).json();
    const authed = { authorization: `Bearer ${token}` };
    const problem = await post("/problems", { title: "my first problem", domain: "d", target: "t" }, authed);
    expect(problem.statusCode, problem.body).toBe(201);
    expect(problem.json().tenantId ?? tenantId).toBeTruthy();
  });

  it("duplicate email is a 409; malformed email/short password are 422", async () => {
    const { post } = await harness();
    expect((await post("/auth/register", creds("dup"))).statusCode).toBe(201);
    expect((await post("/auth/register", creds("dup"))).statusCode).toBe(409);
    expect((await post("/auth/register", { ...creds("bad1"), email: "not-an-email" })).statusCode).toBe(422);
    expect((await post("/auth/register", { ...creds("bad2"), password: "short" })).statusCode).toBe(422);
  });
});

describe("POST /auth/login", () => {
  it("valid credentials -> token that GET /auth/me accepts", async () => {
    const { post, get } = await harness();
    await post("/auth/register", creds("login1"));
    const res = await post("/auth/login", { email: "login1@example.test", password: creds("x").password });
    expect(res.statusCode, res.body).toBe(200);
    const { token } = res.json();
    const me = await get("/auth/me", { authorization: `Bearer ${token}` });
    expect(me.statusCode, me.body).toBe(200);
    expect(me.json().user.email).toBe("login1@example.test");
    expect(me.json().tenantId).toBeTruthy();
    expect(me.body).not.toContain("hash");
  });

  it("unknown email and wrong password are indistinguishable 401s", async () => {
    const { post } = await harness();
    await post("/auth/register", creds("login2"));
    const wrongPw = await post("/auth/login", { email: "login2@example.test", password: "wrong password entirely" });
    const noUser = await post("/auth/login", { email: "ghost@example.test", password: "wrong password entirely" });
    expect(wrongPw.statusCode).toBe(401);
    expect(noUser.statusCode).toBe(401);
    expect(wrongPw.json().detail).toBe(noUser.json().detail);
  });

  it("GET /auth/me without a token is 401", async () => {
    const { get } = await harness();
    expect((await get("/auth/me")).statusCode).toBe(401);
  });
});

describe("tenant self-service settings (bearer, own tenant only)", () => {
  async function owner(sub: string) {
    const { post, get } = await harness();
    const { token, tenantId } = (await post("/auth/register", creds(sub))).json();
    const authed = { authorization: `Bearer ${token}` };
    return { post, get, authed, tenantId };
  }

  it("PUT + GET /tenant/model-configs manage the ACTING tenant's source config", async () => {
    const { post, get, authed } = await owner("cfg1");
    const app = (await getRouteHarness()).app;
    const empty = await app.inject({ method: "PUT", url: "/tenant/model-configs/doc_ray", headers: authed });
    expect(empty.statusCode).toBe(422); // body required — route exists

    const upsert = await app.inject({
      method: "PUT",
      url: "/tenant/model-configs/doc_ray",
      headers: authed,
      payload: { endpointUrl: "https://dray.example/mcp", apiKeyEnvVar: "MY_DRAY_TOKEN" },
    });
    expect(upsert.statusCode, upsert.body).toBe(200);
    expect(upsert.json()).toMatchObject({ service: "doc_ray", apiKeyConfigured: true });
    expect(upsert.body).not.toContain("MY_DRAY_TOKEN");

    const listed = await get("/tenant/model-configs", authed);
    expect(listed.statusCode, listed.body).toBe(200);
    expect(listed.json().items.map((c: { service: string }) => c.service)).toContain("doc_ray");
  });

  it("API keys: issue (raw shown once), list (no raw), revoke — all self-scoped", async () => {
    const { post, get, authed } = await owner("keys1");
    const issued = await post("/tenant/api-keys", { label: "workbench" }, authed);
    expect(issued.statusCode, issued.body).toBe(201);
    const raw = issued.json().key as string;
    expect(raw).toBeTruthy();

    const listed = await get("/tenant/api-keys", authed);
    expect(listed.statusCode).toBe(200);
    expect(listed.body).not.toContain(raw);
    const keyId = listed.json().items[0].id as string;

    const revoked = await post(`/tenant/api-keys/${keyId}/revoke`, {}, authed);
    expect(revoked.statusCode, revoked.body).toBe(200);
    expect(revoked.json().revokedAt).toBeTruthy();
  });

  it("an x-api-key principal cannot reach self-service settings (bearer identity only)", async () => {
    const { post, get, authed } = await owner("keys2");
    const raw = (await post("/tenant/api-keys", { label: "k" }, authed)).json().key as string;
    const byKey = await get("/tenant/model-configs", { "x-api-key": raw });
    expect(byKey.statusCode).toBe(401);
  });
});
