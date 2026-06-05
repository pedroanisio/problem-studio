import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { getRouteHarness } from "../_helpers/httpHarness.js";

let seq = 0;
const suffix = () => `tenant-usage-${Date.now()}-${seq++}`;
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

async function provisionTenant(app: any, signTestJwt: (claims?: Record<string, unknown>) => Promise<string>, id: string) {
  const res = await app.inject({
    method: "POST",
    url: "/admin/tenants",
    headers: auth(await opsJwt(signTestJwt)),
    payload: { id, name: `Tenant ${id}`, ownerUserId: `owner-${id}` },
  });
  expect(res.statusCode, res.body).toBe(201);
}

describe("tenant usage reporting", () => {
  it("summarizes API-call usage events for an ops-admin", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const tenantId = suffix();
    await provisionTenant(app, signTestJwt, tenantId);
    const jwt = await signTestJwt({
      tenant_id: tenantId,
      role: "researcher",
      roles: ["researcher"],
      sub: `metered-${tenantId}`,
    });

    const created = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(jwt),
      payload: { title: "Usage problem", domain: "math", target: "proof" },
    });
    expect(created.statusCode, created.body).toBe(201);

    const usage = await app.inject({
      method: "GET",
      url: `/admin/tenants/${tenantId}/usage`,
      headers: auth(await opsJwt(signTestJwt)),
    });

    expect(usage.statusCode, usage.body).toBe(200);
    expect(usage.json()).toMatchObject({
      tenantId,
      totals: { apiCalls: 1 },
      byStatus: { "201": 1 },
      operations: [{ operation: "CreateProblem", count: 1, statuses: { "201": 1 } }],
    });
  });

  it("reports unknown usage payloads without dropping the event", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const tenantId = suffix();
    await provisionTenant(app, signTestJwt, tenantId);
    await pool.query(
      `INSERT INTO "events_outbox"
       ("id","event_name","payload","tenant_id","status","attempts","max_attempts","created_at")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [randomUUID(), "ApiCallUsageRecorded", {}, tenantId, "pending", 0, 5, new Date()],
    );

    const usage = await app.inject({
      method: "GET",
      url: `/admin/tenants/${tenantId}/usage`,
      headers: auth(await opsJwt(signTestJwt)),
    });

    expect(usage.statusCode, usage.body).toBe(200);
    expect(usage.json()).toMatchObject({
      tenantId,
      totals: { apiCalls: 1 },
      byStatus: { unknown: 1 },
      operations: [{ operation: "unknown", count: 1, statuses: { unknown: 1 } }],
    });
  });

  it("returns not_found for an unknown tenant usage report", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const usage = await app.inject({
      method: "GET",
      url: `/admin/tenants/${suffix()}/usage`,
      headers: auth(await opsJwt(signTestJwt)),
    });

    expect(usage.statusCode, usage.body).toBe(404);
  });
});
