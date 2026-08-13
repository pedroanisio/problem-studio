// End-to-end regression for the frame-front UAT blocker (2026-08-13):
// GET /agents returned 500 ER:INT ("Unsupported state or unable to
// authenticate data") because one row's PII was encrypted under a key the
// server no longer holds, and the list path let the decrypt throw kill the
// whole collection. This test replays the real-world event — write under
// key A, rotate to key B, read — and pins the contract: the list stays 200,
// the poisoned row appears with its unreadable PII fields absent, and rows
// written under the current key round-trip their PII in full.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PII_ENCRYPTION_KEY_ENV } from "../../src/application/compliance/piiEncryption.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const KEY_A = Buffer.alloc(32, 5).toString("base64");
const KEY_B = Buffer.alloc(32, 6).toString("base64");
const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

beforeEach(() => {
  __resetRateLimit();
  process.env[PII_ENCRYPTION_KEY_ENV] = KEY_A;
});

afterEach(() => {
  delete process.env[PII_ENCRYPTION_KEY_ENV];
});

describe("GET /agents with a row encrypted under a stale key", () => {
  it("lists 200 with the poisoned row's PII redacted by omission; healthy rows keep PII", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: "stale-key-list-test",
    });

    // Written under key A — this is the hadamard-seed row's situation.
    const poisoned = await app.inject({
      method: "POST",
      url: "/agents",
      headers: auth(jwt),
      payload: { type: "ai_model", name: "Seed Asserter (stale key)", notes: "written under key A" },
    });
    expect(poisoned.statusCode, poisoned.body).toBe(201);

    // The key rotates: the server no longer holds key A.
    process.env[PII_ENCRYPTION_KEY_ENV] = KEY_B;

    // Written under the current key — must be unaffected throughout.
    const healthy = await app.inject({
      method: "POST",
      url: "/agents",
      headers: auth(jwt),
      payload: { type: "human", name: "Current Key Agent", email: "current@example.com" },
    });
    expect(healthy.statusCode, healthy.body).toBe(201);

    const list = await app.inject({ method: "GET", url: "/agents?limit=100&offset=0", headers: auth(jwt) });
    expect(list.statusCode, list.body).toBe(200);

    const rows: Array<Record<string, unknown>> = Array.isArray(list.json()) ? list.json() : list.json().items ?? [];
    const poisonedRow = rows.find((r) => r.id === poisoned.json().id);
    const healthyRow = rows.find((r) => r.id === healthy.json().id);

    expect(poisonedRow, "poisoned row must still be listed").toBeDefined();
    expect(poisonedRow?.name).toBe("Seed Asserter (stale key)");
    expect(poisonedRow && "notes" in poisonedRow, "unreadable PII must be absent, not 500 the list").toBe(false);

    expect(healthyRow).toBeDefined();
    expect(healthyRow?.email).toBe("current@example.com");
  });

  it("applies the same redaction on the single-row GET", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: "stale-key-get-test",
    });

    const created = await app.inject({
      method: "POST",
      url: "/agents",
      headers: auth(jwt),
      payload: { type: "ai_model", name: "Stale Single", email: "stale@example.com" },
    });
    expect(created.statusCode, created.body).toBe(201);

    process.env[PII_ENCRYPTION_KEY_ENV] = KEY_B;

    const got = await app.inject({ method: "GET", url: `/agents/${created.json().id}`, headers: auth(jwt) });
    expect(got.statusCode, got.body).toBe(200);
    expect(got.json().name).toBe("Stale Single");
    expect("email" in got.json()).toBe(false);
  });
});
