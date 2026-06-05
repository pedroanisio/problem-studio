import { beforeEach, describe, expect, it } from "vitest";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { getRouteHarness } from "../_helpers/httpHarness.js";

let seq = 0;
const suffix = () => `tenant-membership-${Date.now()}-${seq++}`;
const auth = (jwt: string) => ({ authorization: "Bearer " + jwt });

beforeEach(() => __resetRateLimit());

async function opsJwt(signTestJwt: (claims?: Record<string, unknown>) => Promise<string>) {
  return signTestJwt({
    tenant_id: "ops-tenant",
    role: "ops_admin",
    roles: ["admin"],
    sub: `ops-${suffix()}`,
  });
}

async function provisionTenant(app: any, signTestJwt: (claims?: Record<string, unknown>) => Promise<string>, id: string, ownerUserId?: string) {
  const res = await app.inject({
    method: "POST",
    url: "/admin/tenants",
    headers: auth(await opsJwt(signTestJwt)),
    payload: { id, name: `Tenant ${id}`, ownerUserId },
  });
  expect(res.statusCode, res.body).toBe(201);
}

describe("tenant membership enforcement", () => {
  it("denies application-plane access for a provisioned tenant without user membership", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const tenantId = suffix();
    const userId = `outsider-${tenantId}`;
    await provisionTenant(app, signTestJwt, tenantId);

    const jwt = await signTestJwt({
      tenant_id: tenantId,
      role: "viewer",
      roles: ["viewer"],
      sub: userId,
    });
    await pool.query('DELETE FROM "memberships" WHERE "tenant_id" = $1 AND "user_id" = $2', [tenantId, userId]);

    const res = await app.inject({ method: "GET", url: "/problems", headers: auth(jwt) });

    expect(res.statusCode, res.body).toBe(403);
    expect(res.json().detail).toContain("tenant membership is required");
  });

  it("uses the tenant membership role instead of an inflated JWT role", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const tenantId = suffix();
    const userId = `member-${tenantId}`;
    await provisionTenant(app, signTestJwt, tenantId, userId);

    const adminJwt = await signTestJwt({
      tenant_id: tenantId,
      role: "admin",
      roles: ["admin"],
      sub: userId,
    });
    const created = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(adminJwt),
      payload: { title: "Readable after downgrade", domain: "math", target: "proof" },
    });
    expect(created.statusCode, created.body).toBe(201);

    await pool.query('UPDATE "memberships" SET "role" = $1 WHERE "tenant_id" = $2 AND "user_id" = $3', [
      "viewer",
      tenantId,
      userId,
    ]);

    const inflatedJwt = await signTestJwt({
      tenant_id: tenantId,
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: userId,
    });

    const deniedWrite = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(inflatedJwt),
      payload: { title: "Should not write", domain: "math", target: "proof" },
    });
    expect(deniedWrite.statusCode, deniedWrite.body).toBe(403);

    const allowedRead = await app.inject({
      method: "GET",
      url: `/problems/${created.json().id}`,
      headers: auth(inflatedJwt),
    });
    expect(allowedRead.statusCode, allowedRead.body).toBe(200);
    expect(allowedRead.json().id).toBe(created.json().id);
  });
});
