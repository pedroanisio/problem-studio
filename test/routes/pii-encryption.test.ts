import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PII_ENCRYPTION_KEY_ENV, isEncryptedPiiValue } from "../../src/application/compliance/piiEncryption.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const TEST_KEY = Buffer.alloc(32, 9).toString("base64");
const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

beforeEach(() => {
  __resetRateLimit();
  process.env[PII_ENCRYPTION_KEY_ENV] = TEST_KEY;
});

afterEach(() => {
  delete process.env[PII_ENCRYPTION_KEY_ENV];
});

describe("Agent PII encryption at rest", () => {
  it("stores Agent PII encrypted while returning plaintext through the API", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: "pii-encryption-test",
    });

    const created = await app.inject({
      method: "POST",
      url: "/agents",
      headers: auth(jwt),
      payload: {
        type: "human",
        name: "Dr. Ada",
        email: "ada@example.com",
        organization: "Analytical Engine Lab",
        credentials: { token: "secret" },
        notes: "private note",
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json()).toMatchObject({
      email: "ada@example.com",
      organization: "Analytical Engine Lab",
      credentials: { token: "secret" },
      notes: "private note",
    });

    const raw = await pool.query(
      'SELECT email, organization, credentials, notes FROM "agents" WHERE id = $1',
      [created.json().id],
    );
    expect(raw.rows).toHaveLength(1);
    for (const field of ["email", "organization", "credentials", "notes"]) {
      expect(raw.rows[0][field]).not.toEqual(created.json()[field]);
      expect(isEncryptedPiiValue(raw.rows[0][field]), field).toBe(true);
    }

    const got = await app.inject({ method: "GET", url: `/agents/${created.json().id}`, headers: auth(jwt) });
    expect(got.statusCode, got.body).toBe(200);
    expect(got.json()).toMatchObject({
      email: "ada@example.com",
      organization: "Analytical Engine Lab",
      credentials: { token: "secret" },
      notes: "private note",
    });

    const patched = await app.inject({
      method: "PATCH",
      url: `/agents/${created.json().id}`,
      headers: auth(jwt),
      payload: { email: "ada.lovelace@example.com", notes: "updated private note" },
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.json().email).toBe("ada.lovelace@example.com");
    expect(patched.json().notes).toBe("updated private note");

    const rawAfterPatch = await pool.query(
      'SELECT email, organization, credentials, notes FROM "agents" WHERE id = $1',
      [created.json().id],
    );
    expect(isEncryptedPiiValue(rawAfterPatch.rows[0].email)).toBe(true);
    expect(isEncryptedPiiValue(rawAfterPatch.rows[0].notes)).toBe(true);
    expect(rawAfterPatch.rows[0].email).not.toBe("ada.lovelace@example.com");
    expect(rawAfterPatch.rows[0].notes).not.toBe("updated private note");
  });

  it("rejects Agent PII writes when the encryption key is absent", async () => {
    delete process.env[PII_ENCRYPTION_KEY_ENV];
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: "pii-key-missing-test",
    });

    const res = await app.inject({
      method: "POST",
      url: "/agents",
      headers: auth(jwt),
      payload: { type: "human", name: "No Key", email: "nokey@example.com" },
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().code).toBe("ER:VAL");
    expect(res.json().detail).toContain(PII_ENCRYPTION_KEY_ENV);
  });
});
