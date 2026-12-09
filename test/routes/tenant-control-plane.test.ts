import { beforeEach, describe, expect, it } from "vitest";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { getRouteHarness } from "../_helpers/httpHarness.js";

// Admin control-plane endpoints (docs/architecture/admin-control-plane-api-spec.md §A–§F).
// Every `opsJwt()` mints a fresh subject, so each admin request is a distinct
// rate-limit principal — matching test/routes/tenant-admin.test.ts.

let seq = 0;
const suffix = () => `cp-${Date.now()}-${seq++}`;
const auth = (jwt: string) => ({ authorization: "Bearer " + jwt });

beforeEach(() => __resetRateLimit());

async function opsJwt(signTestJwt: (claims?: Record<string, unknown>) => Promise<string>) {
  return signTestJwt({ tenant_id: "ops-tenant", role: "ops_admin", roles: ["admin"], sub: `ops-${suffix()}` });
}

async function provision(
  app: Awaited<ReturnType<typeof getRouteHarness>>["app"],
  signTestJwt: (claims?: Record<string, unknown>) => Promise<string>,
  payload: Record<string, unknown>,
) {
  const res = await app.inject({ method: "POST", url: "/admin/tenants", headers: auth(await opsJwt(signTestJwt)), payload });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe("A. tenant read surface", () => {
  it("lists and reads tenants back, with filters, pagination, and 404", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const a = suffix();
    const b = suffix();
    await provision(app, signTestJwt, { id: a, name: "Alpha Co", plan: "pro" });
    await provision(app, signTestJwt, { id: b, name: "Beta Co", plan: "free" });

    const list = await app.inject({ method: "GET", url: "/admin/tenants?limit=200", headers: auth(await opsJwt(signTestJwt)) });
    expect(list.statusCode, list.body).toBe(200);
    const ids = list.json().data.map((t: { id: string }) => t.id);
    expect(ids).toEqual(expect.arrayContaining([a, b]));
    expect(list.json().pagination).toMatchObject({ limit: 200, offset: 0 });
    expect(list.json().pagination.total).toBeGreaterThanOrEqual(2);

    const byPlan = await app.inject({ method: "GET", url: `/admin/tenants?plan=pro&limit=200`, headers: auth(await opsJwt(signTestJwt)) });
    expect(byPlan.json().data.every((t: { plan: string }) => t.plan === "pro")).toBe(true);
    expect(byPlan.json().data.map((t: { id: string }) => t.id)).toContain(a);

    const detail = await app.inject({ method: "GET", url: `/admin/tenants/${a}`, headers: auth(await opsJwt(signTestJwt)) });
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json()).toMatchObject({
      tenant: { id: a, name: "Alpha Co", plan: "pro", status: "active" },
      summary: { memberships: 0, activeApiKeys: 1, modelConfigs: 0 }, // owner key issued at provision
    });

    const missing = await app.inject({ method: "GET", url: `/admin/tenants/${a}-missing`, headers: auth(await opsJwt(signTestJwt)) });
    expect(missing.statusCode).toBe(404);
  });

  it("rejects non-ops principals on the fleet read surface (403)", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const userJwt = await signTestJwt({ tenant_id: "t", role: "admin", roles: ["admin"], sub: `denied-${suffix()}` });
    const denied = await app.inject({ method: "GET", url: "/admin/tenants", headers: auth(userJwt) });
    expect(denied.statusCode, denied.body).toBe(403);
  });
});

describe("B. tenant lifecycle — reactivate", () => {
  it("reactivates a suspended tenant and is idempotent when already active", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    await provision(app, signTestJwt, { id, name: "Reactivatable" });

    await app.inject({ method: "POST", url: `/admin/tenants/${id}/suspend`, headers: auth(await opsJwt(signTestJwt)) });
    const react = await app.inject({ method: "POST", url: `/admin/tenants/${id}/reactivate`, headers: auth(await opsJwt(signTestJwt)) });
    expect(react.statusCode, react.body).toBe(200);
    expect(react.json()).toMatchObject({ id, status: "active" });

    const again = await app.inject({ method: "POST", url: `/admin/tenants/${id}/reactivate`, headers: auth(await opsJwt(signTestJwt)) });
    expect(again.statusCode).toBe(200);
    expect(again.json().status).toBe("active");

    const missing = await app.inject({ method: "POST", url: `/admin/tenants/${id}-x/reactivate`, headers: auth(await opsJwt(signTestJwt)) });
    expect(missing.statusCode).toBe(404);
  });

  it("refuses to reactivate or suspend a tenant stuck in offboarding (409)", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const id = suffix();
    const now = new Date().toISOString();
    await pool.query(
      'INSERT INTO "tenants" (id, name, status, plan, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [id, "Offboarding", "offboarding", "free", now, now],
    );
    const react = await app.inject({ method: "POST", url: `/admin/tenants/${id}/reactivate`, headers: auth(await opsJwt(signTestJwt)) });
    expect(react.statusCode, react.body).toBe(409);
    const suspend = await app.inject({ method: "POST", url: `/admin/tenants/${id}/suspend`, headers: auth(await opsJwt(signTestJwt)) });
    expect(suspend.statusCode, suspend.body).toBe(409);
  });
});

describe("C. API-key lifecycle", () => {
  it("provisions a usable key and authenticates an app-plane request with it", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    const provisioned = await provision(app, signTestJwt, { id, name: "Keyed tenant" });
    expect(provisioned.apiKey).toMatchObject({ tenantId: id, prefix: expect.stringMatching(/^psk_live_/) });
    expect(provisioned.apiKey.key).toMatch(/^psk_live_/);

    const created = await app.inject({
      method: "POST",
      url: "/problems",
      headers: { "x-api-key": provisioned.apiKey.key },
      payload: { title: "Made with an API key", domain: "math", target: "proof" },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().tenantId).toBe(id);
  });

  it("issues, lists (never leaking the secret), rotates, and revokes keys", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    await provision(app, signTestJwt, { id, name: "Key mgmt", issueOwnerApiKey: false });

    const issued = await app.inject({
      method: "POST",
      url: `/admin/tenants/${id}/api-keys`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { label: "panel" },
    });
    expect(issued.statusCode, issued.body).toBe(201);
    const rawKey = issued.json().key as string;
    const keyId = issued.json().id as string;
    expect(rawKey).toMatch(/^psk_live_/);

    const list = await app.inject({ method: "GET", url: `/admin/tenants/${id}/api-keys`, headers: auth(await opsJwt(signTestJwt)) });
    expect(list.statusCode, list.body).toBe(200);
    expect(list.body).not.toContain(rawKey);
    expect(list.body).not.toContain("hash");
    expect(list.json().data[0]).toMatchObject({ id: keyId, label: "panel", active: true });

    // the issued key works on the app plane
    const okBefore = await app.inject({ method: "GET", url: "/problems", headers: { "x-api-key": rawKey } });
    expect(okBefore.statusCode, okBefore.body).toBe(200);

    // rotate (grace 0): old key dies immediately, new key works
    const rotate = await app.inject({
      method: "POST",
      url: `/admin/tenants/${id}/api-keys/${keyId}/rotate`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { gracePeriodMinutes: 0 },
    });
    expect(rotate.statusCode, rotate.body).toBe(201);
    expect(rotate.json()).toMatchObject({ rotatedFrom: keyId });
    const newRaw = rotate.json().key as string;

    const oldDead = await app.inject({ method: "GET", url: "/problems", headers: { "x-api-key": rawKey } });
    expect(oldDead.statusCode).toBe(401);
    const newOk = await app.inject({ method: "GET", url: "/problems", headers: { "x-api-key": newRaw } });
    expect(newOk.statusCode, newOk.body).toBe(200);

    // revoke is idempotent
    const newKeyId = rotate.json().id as string;
    const revoke1 = await app.inject({ method: "POST", url: `/admin/tenants/${id}/api-keys/${newKeyId}/revoke`, headers: auth(await opsJwt(signTestJwt)) });
    expect(revoke1.statusCode, revoke1.body).toBe(200);
    const revoke2 = await app.inject({ method: "POST", url: `/admin/tenants/${id}/api-keys/${newKeyId}/revoke`, headers: auth(await opsJwt(signTestJwt)) });
    expect(revoke2.statusCode).toBe(200);
    expect(revoke1.json().revokedAt).toBe(revoke2.json().revokedAt);

    // rotating an already-revoked key is a 409
    const rerotate = await app.inject({ method: "POST", url: `/admin/tenants/${id}/api-keys/${newKeyId}/rotate`, headers: auth(await opsJwt(signTestJwt)), payload: {} });
    expect(rerotate.statusCode).toBe(409);
  });
});

describe("D. membership management", () => {
  it("adds, lists, changes role, removes, and enforces the last-admin invariant", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    const owner = `owner-${id}`;
    await provision(app, signTestJwt, { id, name: "Governed", ownerUserId: owner });

    const list0 = await app.inject({ method: "GET", url: `/admin/tenants/${id}/memberships`, headers: auth(await opsJwt(signTestJwt)) });
    expect(list0.json().data).toEqual([expect.objectContaining({ userId: owner, role: "admin" })]);
    const ownerMembershipId = list0.json().data[0].id as string;

    // cannot demote or remove the only admin
    const demote = await app.inject({ method: "PATCH", url: `/admin/tenants/${id}/memberships/${ownerMembershipId}`, headers: auth(await opsJwt(signTestJwt)), payload: { role: "viewer" } });
    expect(demote.statusCode, demote.body).toBe(409);
    const removeOnly = await app.inject({ method: "DELETE", url: `/admin/tenants/${id}/memberships/${ownerMembershipId}`, headers: auth(await opsJwt(signTestJwt)) });
    expect(removeOnly.statusCode).toBe(409);

    // add a researcher
    const add = await app.inject({ method: "POST", url: `/admin/tenants/${id}/memberships`, headers: auth(await opsJwt(signTestJwt)), payload: { userId: `r-${id}`, role: "researcher" } });
    expect(add.statusCode, add.body).toBe(201);
    const researcherId = add.json().id as string;

    // duplicate user is 409
    const dup = await app.inject({ method: "POST", url: `/admin/tenants/${id}/memberships`, headers: auth(await opsJwt(signTestJwt)), payload: { userId: `r-${id}`, role: "viewer" } });
    expect(dup.statusCode).toBe(409);

    // promote researcher → admin, then the owner can be removed (2 admins now)
    const promote = await app.inject({ method: "PATCH", url: `/admin/tenants/${id}/memberships/${researcherId}`, headers: auth(await opsJwt(signTestJwt)), payload: { role: "admin" } });
    expect(promote.statusCode, promote.body).toBe(200);
    const removeOwner = await app.inject({ method: "DELETE", url: `/admin/tenants/${id}/memberships/${ownerMembershipId}`, headers: auth(await opsJwt(signTestJwt)) });
    expect(removeOwner.statusCode, removeOwner.body).toBe(200);
    expect(removeOwner.json()).toMatchObject({ id: ownerMembershipId, removed: true });

    // bad role rejected
    const bad = await app.inject({ method: "POST", url: `/admin/tenants/${id}/memberships`, headers: auth(await opsJwt(signTestJwt)), payload: { userId: `x-${id}`, role: "superuser" } });
    expect(bad.statusCode).toBe(422);
  });
});

describe("E. fleet usage", () => {
  it("aggregates fleet usage with mandatory honesty flags", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    const p = await provision(app, signTestJwt, { id, name: "Usage tenant" });
    for (let i = 0; i < 3; i++) {
      await app.inject({
        method: "POST",
        url: "/problems",
        headers: { "x-api-key": p.apiKey.key },
        payload: { title: `usage ${i}`, domain: "math", target: "proof" },
      });
    }

    const usage = await app.inject({ method: "GET", url: "/admin/usage?groupBy=tenant&limit=200", headers: auth(await opsJwt(signTestJwt)) });
    expect(usage.statusCode, usage.body).toBe(200);
    const body = usage.json();
    expect(body.source).toBe("outbox");
    expect(body.incomplete).toBe(true);
    expect(body.totals.apiCalls).toBeGreaterThanOrEqual(3);
    expect(body.window).toMatchObject({ from: expect.any(String), to: expect.any(String) });
    const row = body.data.find((d: { key: string }) => d.key === id);
    expect(row.apiCalls).toBeGreaterThanOrEqual(3);

    const badGroup = await app.inject({ method: "GET", url: "/admin/usage?groupBy=nonsense", headers: auth(await opsJwt(signTestJwt)) });
    expect(badGroup.statusCode).toBe(422);
  });
});

describe("coverage: filters, grouping, options, and error paths", () => {
  it("filters tenants by status and by case-insensitive name query", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    await provision(app, signTestJwt, { id, name: `Zeta ${id}` });
    await app.inject({ method: "POST", url: `/admin/tenants/${id}/suspend`, headers: auth(await opsJwt(signTestJwt)) });

    const byStatus = await app.inject({ method: "GET", url: `/admin/tenants?status=suspended&limit=200`, headers: auth(await opsJwt(signTestJwt)) });
    expect(byStatus.statusCode, byStatus.body).toBe(200);
    expect(byStatus.json().data.map((t: { id: string }) => t.id)).toContain(id);
    expect(byStatus.json().data.every((t: { status: string }) => t.status === "suspended")).toBe(true);

    const byQ = await app.inject({ method: "GET", url: `/admin/tenants?q=${encodeURIComponent(`zeta ${id}`)}&limit=200`, headers: auth(await opsJwt(signTestJwt)) });
    expect(byQ.json().data.map((t: { id: string }) => t.id)).toContain(id);
  });

  it("groups fleet usage by plan and by operation over an explicit window", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    const p = await provision(app, signTestJwt, { id, name: "Grouped", plan: "enterprise" });
    await app.inject({ method: "POST", url: "/problems", headers: { "x-api-key": p.apiKey.key }, payload: { title: "g", domain: "math", target: "proof" } });
    const today = new Date().toISOString().slice(0, 10);

    const byPlan = await app.inject({ method: "GET", url: `/admin/usage?groupBy=plan&from=${today}&to=${today}&limit=200`, headers: auth(await opsJwt(signTestJwt)) });
    expect(byPlan.statusCode, byPlan.body).toBe(200);
    expect(byPlan.json().groupBy).toBe("plan");
    expect(byPlan.json().data.map((d: { key: string }) => d.key)).toContain("enterprise");

    const byOp = await app.inject({ method: "GET", url: `/admin/usage?groupBy=operation&limit=200`, headers: auth(await opsJwt(signTestJwt)) });
    expect(byOp.json().data.map((d: { key: string }) => d.key)).toContain("CreateProblem");

    const byService = await app.inject({ method: "GET", url: `/admin/usage?groupBy=service`, headers: auth(await opsJwt(signTestJwt)) });
    expect(byService.statusCode).toBe(200);
    expect(byService.json().source).toBe("outbox");
  });

  it("issues a key with label + future expiry and records all recovery fields", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    await provision(app, signTestJwt, { id, name: "Options", issueOwnerApiKey: false });
    const future = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

    const issued = await app.inject({
      method: "POST",
      url: `/admin/tenants/${id}/api-keys`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { label: "ci", expiresAt: future },
    });
    expect(issued.statusCode, issued.body).toBe(201);
    expect(issued.json()).toMatchObject({ label: "ci", expiresAt: future, active: true });

    // rotate with a grace window and a label override → old key revokes in the future
    const keyId = issued.json().id as string;
    const rotate = await app.inject({
      method: "POST",
      url: `/admin/tenants/${id}/api-keys/${keyId}/rotate`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { gracePeriodMinutes: 60, label: "ci-rotated" },
    });
    expect(rotate.statusCode, rotate.body).toBe(201);
    expect(rotate.json()).toMatchObject({ label: "ci-rotated" });
    expect(Date.parse(rotate.json().previousRevokesAt)).toBeGreaterThan(Date.now());

    const put = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${id}/recovery-policy`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { rpoMinutes: 5, rtoMinutes: 30, backupExpiryWindowDays: 60, restoreDrillIntervalDays: 14 },
    });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json().backup).toMatchObject({ rpoMinutes: 5, rtoMinutes: 30, backupExpiryWindowDays: 60, restoreDrillIntervalDays: 14 });
  });

  it("covers bare-key, expired-key, pagination, and platform-default branches", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    await provision(app, signTestJwt, { id, name: "Branches", issueOwnerApiKey: false });

    // bare issue: no label, no expiry
    const bare = await app.inject({ method: "POST", url: `/admin/tenants/${id}/api-keys`, headers: auth(await opsJwt(signTestJwt)), payload: {} });
    expect(bare.statusCode, bare.body).toBe(201);
    expect(bare.json().label).toBeNull();
    expect(bare.json().expiresAt).toBeNull();

    // expired key: cannot authenticate and is reported inactive
    const past = new Date(Date.now() - 1000).toISOString();
    const expired = await app.inject({ method: "POST", url: `/admin/tenants/${id}/api-keys`, headers: auth(await opsJwt(signTestJwt)), payload: { expiresAt: past } });
    expect(expired.statusCode, expired.body).toBe(201);
    expect(expired.json().active).toBe(false);
    const dead = await app.inject({ method: "GET", url: "/problems", headers: { "x-api-key": expired.json().key } });
    expect(dead.statusCode).toBe(401);

    // explicit pagination on the list endpoints
    const klist = await app.inject({ method: "GET", url: `/admin/tenants/${id}/api-keys?limit=1&offset=0`, headers: auth(await opsJwt(signTestJwt)) });
    expect(klist.json().pagination.limit).toBe(1);
    const mlist = await app.inject({ method: "GET", url: `/admin/tenants/${id}/memberships?limit=5&offset=0`, headers: auth(await opsJwt(signTestJwt)) });
    expect(mlist.statusCode).toBe(200);

    // recovery GET with no override → platform default
    const g0 = await app.inject({ method: "GET", url: `/admin/tenants/${id}/recovery-policy`, headers: auth(await opsJwt(signTestJwt)) });
    expect(g0.json()).toMatchObject({ source: "platform_default", enforcement: "advisory" });
  });

  it("rejects invalid bodies and query params with 422 across endpoints", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    await provision(app, signTestJwt, { id, name: "Validation", ownerUserId: `o-${id}` });
    const ops = async () => auth(await opsJwt(signTestJwt));

    const cases: Array<[string, string, Record<string, unknown> | undefined]> = [
      ["POST", `/admin/tenants/${id}/api-keys`, { expiresAt: "not-a-date" }],
      ["GET", `/admin/tenants?limit=9999`, undefined],
      ["GET", `/admin/tenants/${id}/api-keys?limit=0`, undefined],
      ["GET", `/admin/tenants/${id}/memberships?limit=0`, undefined],
      ["PUT", `/admin/tenants/${id}/recovery-policy`, { rpoMinutes: -1 }],
    ];
    for (const [method, url, payload] of cases) {
      const res = await app.inject({ method: method as "GET", url, headers: await ops(), ...(payload ? { payload } : {}) });
      expect(res.statusCode, `${method} ${url} → ${res.body}`).toBe(422);
    }

    const keyList = await app.inject({ method: "GET", url: `/admin/tenants/${id}/api-keys`, headers: await ops() });
    const keyId = keyList.json().data[0].id as string;
    const badRotate = await app.inject({ method: "POST", url: `/admin/tenants/${id}/api-keys/${keyId}/rotate`, headers: await ops(), payload: { gracePeriodMinutes: 99999 } });
    expect(badRotate.statusCode, badRotate.body).toBe(422);

    const mList = await app.inject({ method: "GET", url: `/admin/tenants/${id}/memberships`, headers: await ops() });
    const mId = mList.json().data[0].id as string;
    const badPatch = await app.inject({ method: "PATCH", url: `/admin/tenants/${id}/memberships/${mId}`, headers: await ops(), payload: { role: "nope" } });
    expect(badPatch.statusCode).toBe(422);

    // partial override → exercises the per-field "?? null" fallbacks on the write + merge paths
    const partial = await app.inject({ method: "PUT", url: `/admin/tenants/${id}/recovery-policy`, headers: await ops(), payload: { backupExpiryWindowDays: 99 } });
    expect(partial.statusCode, partial.body).toBe(200);
    expect(partial.json().backup.backupExpiryWindowDays).toBe(99);
  });

  it("covers tenant-missing, empty-body, override-update, and bare-rotate branches", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    await provision(app, signTestJwt, { id, name: "Edge", ownerUserId: `o-${id}` });
    const ops = async () => auth(await opsJwt(signTestJwt));

    // tenant-missing on rotate / revoke / recovery PUT
    expect((await app.inject({ method: "POST", url: `/admin/tenants/${id}-x/api-keys/k/rotate`, headers: await ops(), payload: {} })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/admin/tenants/${id}-x/api-keys/k/revoke`, headers: await ops() })).statusCode).toBe(404);
    expect((await app.inject({ method: "PUT", url: `/admin/tenants/${id}-x/recovery-policy`, headers: await ops(), payload: {} })).statusCode).toBe(404);

    // empty-body issue (req.body undefined → "?? {}") yields a usable, unlabeled key
    const issued = await app.inject({ method: "POST", url: `/admin/tenants/${id}/api-keys`, headers: await ops() });
    expect(issued.statusCode, issued.body).toBe(201);
    const keyId = issued.json().id as string;

    // rotate the bare key with no body → label "?? old.label ?? null" both-null path + default grace
    const rot = await app.inject({ method: "POST", url: `/admin/tenants/${id}/api-keys/${keyId}/rotate`, headers: await ops() });
    expect(rot.statusCode, rot.body).toBe(201);
    expect(rot.json().label).toBeNull();

    // two successive recovery PUTs → insert path then the update-existing-override path
    await app.inject({ method: "PUT", url: `/admin/tenants/${id}/recovery-policy`, headers: await ops(), payload: { rpoMinutes: 10 } });
    const second = await app.inject({ method: "PUT", url: `/admin/tenants/${id}/recovery-policy`, headers: await ops(), payload: { rtoMinutes: 20 } });
    expect(second.statusCode, second.body).toBe(200);
    expect(second.json().backup.rtoMinutes).toBe(20);
  });

  it("provisions a tenant without an explicit id (generated) and without an owner", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const res = await app.inject({ method: "POST", url: "/admin/tenants", headers: auth(await opsJwt(signTestJwt)), payload: { name: "Auto id" } });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().tenant.id).toEqual(expect.any(String));
    expect(res.json().ownerMembership).toBeNull();
  });

  it("returns 404 for key/membership ops on a missing tenant or missing child", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    await provision(app, signTestJwt, { id, name: "Missing children" });
    const ops = async () => auth(await opsJwt(signTestJwt));

    expect((await app.inject({ method: "GET", url: `/admin/tenants/${id}-x/api-keys`, headers: await ops() })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/admin/tenants/${id}-x/api-keys`, headers: await ops(), payload: {} })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/admin/tenants/${id}/api-keys/nope/revoke`, headers: await ops() })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/admin/tenants/${id}/api-keys/nope/rotate`, headers: await ops(), payload: {} })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/admin/tenants/${id}-x/memberships`, headers: await ops() })).statusCode).toBe(404);
    expect((await app.inject({ method: "PATCH", url: `/admin/tenants/${id}/memberships/nope`, headers: await ops(), payload: { role: "viewer" } })).statusCode).toBe(404);
    expect((await app.inject({ method: "DELETE", url: `/admin/tenants/${id}/memberships/nope`, headers: await ops() })).statusCode).toBe(404);
  });
});

describe("F. recovery policy — advisory write", () => {
  it("records advisory targets, reflects them in GET, and refuses enforced (501)", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    await provision(app, signTestJwt, { id, name: "DR tenant" });

    const put = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${id}/recovery-policy`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { rpoMinutes: 5, rtoMinutes: 30 },
    });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json()).toMatchObject({
      tenantId: id,
      enforcement: "advisory",
      source: "tenant_override",
      backup: { rpoMinutes: 5, rtoMinutes: 30 },
    });

    const get = await app.inject({ method: "GET", url: `/admin/tenants/${id}/recovery-policy`, headers: auth(await opsJwt(signTestJwt)) });
    expect(get.json()).toMatchObject({ source: "tenant_override", enforcement: "advisory", backup: { rpoMinutes: 5, rtoMinutes: 30 } });

    const enforced = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${id}/recovery-policy`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { enforcement: "enforced" },
    });
    expect(enforced.statusCode, enforced.body).toBe(501);
  });
});
