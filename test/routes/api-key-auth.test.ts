import crypto from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { getRouteHarness } from "../_helpers/httpHarness.js";

let seq = 0;
const suffix = () => `api-key-auth-${Date.now()}-${seq++}`;
const auth = (jwt: string) => ({ authorization: "Bearer " + jwt });
const apiKeyHash = (key: string) => crypto.createHash("sha256").update(key).digest("hex");

beforeEach(() => __resetRateLimit());

async function opsJwt(signTestJwt: (claims?: Record<string, unknown>) => Promise<string>) {
  return signTestJwt({
    tenant_id: "ops-tenant",
    role: "ops_admin",
    roles: ["admin"],
    sub: `ops-${suffix()}`,
  });
}

async function provisionTenant(app: any, signTestJwt: (claims?: Record<string, unknown>) => Promise<string>, id: string) {
  const res = await app.inject({
    method: "POST",
    url: "/admin/tenants",
    headers: auth(await opsJwt(signTestJwt)),
    payload: { id, name: `Tenant ${id}` },
  });
  expect(res.statusCode, res.body).toBe(201);
}

describe("tenant API-key authentication", () => {
  it("allows application-plane CRUD with a stored unrevoked tenant API key", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const tenantId = suffix();
    const key = `psk_live_${tenantId}`;
    await provisionTenant(app, signTestJwt, tenantId);
    await pool.query(
      'INSERT INTO "api_keys" ("id","tenant_id","hash","created_at","revoked_at") VALUES ($1,$2,$3,$4,$5)',
      [`key-${tenantId}`, tenantId, apiKeyHash(key), new Date(), null],
    );

    const created = await app.inject({
      method: "POST",
      url: "/problems",
      headers: { "x-api-key": key },
      payload: { title: "API key problem", domain: "math", target: "proof" },
    });

    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().tenantId).toBe(tenantId);
  });

  it("rejects revoked tenant API keys before application access", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const tenantId = suffix();
    const key = `psk_live_revoked_${tenantId}`;
    await provisionTenant(app, signTestJwt, tenantId);
    await pool.query(
      'INSERT INTO "api_keys" ("id","tenant_id","hash","created_at","revoked_at") VALUES ($1,$2,$3,$4,$5)',
      [`key-${tenantId}`, tenantId, apiKeyHash(key), new Date(), new Date()],
    );

    const res = await app.inject({
      method: "GET",
      url: "/problems",
      headers: { "x-api-key": key },
    });

    expect(res.statusCode, res.body).toBe(401);
  });
});
