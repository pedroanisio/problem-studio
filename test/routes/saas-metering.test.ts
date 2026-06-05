import { beforeEach, describe, expect, it } from "vitest";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { getRouteHarness } from "../_helpers/httpHarness.js";

let seq = 0;
const suffix = () => `saas-metering-${Date.now()}-${seq++}`;
const auth = (jwt: string) => ({ authorization: "Bearer " + jwt });

beforeEach(() => __resetRateLimit());

describe("SaaS request metering", () => {
  it("emits a tenant-tagged API-call usage event for successful CRUD requests", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const tenantId = suffix();
    const jwt = await signTestJwt({
      tenant_id: tenantId,
      role: "researcher",
      roles: ["researcher"],
      sub: `metered-${tenantId}`,
    });

    const res = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(jwt),
      payload: { title: "Metered problem", domain: "math", target: "proof" },
    });
    expect(res.statusCode, res.body).toBe(201);

    const events = await pool.query(
      `SELECT event_name, tenant_id, payload
       FROM "events_outbox"
       WHERE event_name = 'ApiCallUsageRecorded' AND tenant_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [tenantId],
    );
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0].tenant_id).toBe(tenantId);
    expect(events.rows[0].payload).toMatchObject({
      operation: "CreateProblem",
      method: "POST",
      route: "/problems",
      status: 201,
      principalScope: `subject:metered-${tenantId}`,
    });
  });
});
