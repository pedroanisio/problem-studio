// Unit tests for the local-bearer fallback path of authenticate() and the
// unauthorized rejection. The JWKS/jose happy path is covered through the HTTP
// harness (which mints RS256 tokens); here we drive the HMAC "local.<b64>.<sig>"
// scheme by setting AUTH_ACCESS_TOKEN_SECRET and ensuring no JWKS verifier is
// configured, so the bearer loop falls through to readLocalBearer.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import crypto from "node:crypto";
import { createPgMemHarness } from "../_helpers/httpHarness.js";

const SECRET = "unit-auth-secret";

// Configure the module's load-time env BEFORE importing it.
process.env.AUTH_ACCESS_TOKEN_SECRET = SECRET;
delete process.env.JWKS_URI;
delete process.env.OAUTH_AUDIENCE;
delete process.env.OIDC_ISSUER_URL;

let authenticate: (req: any, allowed: string[]) => Promise<void>;

beforeAll(async () => {
  ({ authenticate } = await import("../../src/generated/middleware/auth.js"));
});

afterAll(() => {
  process.env.AUTH_ACCESS_TOKEN_SECRET = SECRET;
});

function localToken(payload: Record<string, unknown>): string {
  const enc = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update("local." + enc).digest("hex");
  return "local." + enc + "." + sig;
}

const future = () => Math.floor(Date.now() / 1000) + 600;

function req(authorization?: string): any {
  return { headers: authorization === undefined ? {} : { authorization } };
}

describe("authenticate — local bearer", () => {
  it("verifies a well-formed local token and populates req.auth", async () => {
    const r = req("Bearer " + localToken({
      sub: "u1", tenant_id: "t1", role: "researcher", scope: "read write", exp: future(),
    }));
    await authenticate(r, ["bearerAuth"]);
    expect(r.auth.scheme).toBe("bearerAuth");
    expect(r.auth.schemes).toEqual(["bearerAuth"]);
    expect(r.auth.subject).toBe("u1");
    expect(r.auth.tenantId).toBe("t1");
    expect(r.auth.role).toBe("researcher");
    expect(r.auth.roles).toEqual(["researcher"]); // derived from single role claim
    expect(r.auth.scopes).toEqual(["read", "write"]);
  });

  it("derives id from uid and accepts a scopes[] array and roles[]", async () => {
    const r = req("Bearer " + localToken({
      uid: "user-9", roles: ["admin", "researcher"], scopes: ["a", "b"], exp: future(),
    }));
    await authenticate(r, ["bearerAuth"]);
    expect(r.auth.id).toBe("user-9");
    expect(r.auth.role).toBe("admin"); // role derived from roles[0]
    expect(r.auth.roles).toEqual(["admin", "researcher"]);
    expect(r.auth.scopes).toEqual(["a", "b"]);
  });

  it("derives id from an explicit id claim and accepts missing roles/scopes", async () => {
    const r = req("Bearer " + localToken({
      id: "explicit-id", tenant_id: "t2", exp: future(),
    }));
    await authenticate(r, ["bearerAuth"]);
    expect(r.auth.id).toBe("explicit-id");
    expect(r.auth.roles).toEqual([]);
    expect(r.auth.scopes).toEqual([]);
  });

  it("rejects a token with no numeric expiration", async () => {
    await expect(authenticate(req("Bearer " + localToken({ sub: "u1" })), ["bearerAuth"]))
      .rejects.toMatchObject({ errorClass: "unauthorized" });
  });

  it("skips unknown allowed schemes and still accepts a later bearer scheme", async () => {
    const r = req("Bearer " + localToken({ sub: "u1", exp: future() }));
    await authenticate(r, ["unknownScheme", "bearerAuth"]);
    expect(r.auth.scheme).toBe("bearerAuth");
  });

  it("rejects a valid local token when no allowed scheme can consume it", async () => {
    await expect(authenticate(req("Bearer " + localToken({ sub: "u1", exp: future() })), ["unknownScheme"]))
      .rejects.toMatchObject({ errorClass: "unauthorized" });
  });

  it("surfaces missing local auth secret when the module loads without one", async () => {
    const previous = process.env.AUTH_ACCESS_TOKEN_SECRET;
    delete process.env.AUTH_ACCESS_TOKEN_SECRET;
    vi.resetModules();
    const { authenticate: isolatedAuthenticate } = await import("../../src/generated/middleware/auth.js");
    await expect(isolatedAuthenticate(req("Bearer local.payload.signature"), ["bearerAuth"]))
      .rejects.toThrow("Missing required auth env var");
    process.env.AUTH_ACCESS_TOKEN_SECRET = previous ?? SECRET;
    vi.resetModules();
    ({ authenticate } = await import("../../src/generated/middleware/auth.js"));
  });

  it("reads the required local auth secret from env when it was absent at module load", async () => {
    const previous = process.env.AUTH_ACCESS_TOKEN_SECRET;
    delete process.env.AUTH_ACCESS_TOKEN_SECRET;
    vi.resetModules();
    const { authenticate: isolatedAuthenticate } = await import("../../src/generated/middleware/auth.js");

    process.env.AUTH_ACCESS_TOKEN_SECRET = SECRET;
    const r = req("Bearer " + localToken({ sub: "late-secret", exp: future() }));
    await isolatedAuthenticate(r, ["bearerAuth"]);
    expect(r.auth.subject).toBe("late-secret");

    process.env.AUTH_ACCESS_TOKEN_SECRET = previous ?? SECRET;
    vi.resetModules();
    ({ authenticate } = await import("../../src/generated/middleware/auth.js"));
  });

  it("tries configured JWKS verification and rejects when the JWT verifier throws", async () => {
    const previousSecret = process.env.AUTH_ACCESS_TOKEN_SECRET;
    const previousJwks = process.env.JWKS_URI;
    process.env.JWKS_URI = "http://127.0.0.1:1/.well-known/jwks.json";
    process.env.AUTH_ACCESS_TOKEN_SECRET = SECRET;
    vi.resetModules();
    const { authenticate: isolatedAuthenticate } = await import("../../src/generated/middleware/auth.js");

    await expect(isolatedAuthenticate(req("Bearer not-a-jwt"), ["bearerAuth"]))
      .rejects.toMatchObject({ errorClass: "unauthorized" });

    if (previousJwks === undefined) delete process.env.JWKS_URI;
    else process.env.JWKS_URI = previousJwks;
    process.env.AUTH_ACCESS_TOKEN_SECRET = previousSecret ?? SECRET;
    vi.resetModules();
    ({ authenticate } = await import("../../src/generated/middleware/auth.js"));
  });

  it("rejects an expired local token (unauthorized)", async () => {
    const r = req("Bearer " + localToken({ sub: "u1", exp: Math.floor(Date.now() / 1000) - 5 }));
    await expect(authenticate(r, ["bearerAuth"])).rejects.toMatchObject({ errorClass: "unauthorized" });
  });

  it("rejects a token whose scope prefix is not 'local'", async () => {
    const enc = Buffer.from(JSON.stringify({ sub: "u", exp: future() })).toString("base64url");
    const sig = crypto.createHmac("sha256", SECRET).update("remote." + enc).digest("hex");
    await expect(authenticate(req("Bearer remote." + enc + "." + sig), ["bearerAuth"]))
      .rejects.toMatchObject({ errorClass: "unauthorized" });
  });

  it("rejects a token with a bad signature", async () => {
    const enc = Buffer.from(JSON.stringify({ sub: "u", exp: future() })).toString("base64url");
    await expect(authenticate(req("Bearer local." + enc + ".deadbeef"), ["bearerAuth"]))
      .rejects.toMatchObject({ errorClass: "unauthorized" });
  });

  it("rejects a structurally malformed bearer token (not 3 parts)", async () => {
    await expect(authenticate(req("Bearer not.two"), ["bearerAuth"]))
      .rejects.toMatchObject({ errorClass: "unauthorized" });
  });

  it("rejects when no Authorization header is present", async () => {
    await expect(authenticate(req(), ["bearerAuth"]))
      .rejects.toMatchObject({ errorClass: "unauthorized" });
  });

  it("rejects a correctly-signed local token whose payload is not valid JSON", async () => {
    // Exercises the JSON.parse catch in readLocalBearer: the signature is
    // valid, but the base64url payload decodes to a non-JSON string.
    const enc = Buffer.from("this is not json {", "utf8").toString("base64url");
    const sig = crypto.createHmac("sha256", SECRET).update("local." + enc).digest("hex");
    await expect(authenticate(req("Bearer local." + enc + "." + sig), ["bearerAuth"]))
      .rejects.toMatchObject({ errorClass: "unauthorized" });
  });
});

describe("authenticate — tenant API keys", () => {
  afterAll(async () => {
    delete (globalThis as { __SPECFORGE_POOL__?: unknown }).__SPECFORGE_POOL__;
    vi.resetModules();
    ({ authenticate } = await import("../../src/generated/middleware/auth.js"));
  });

  function apiKeyHash(key: string): string {
    return crypto.createHash("sha256").update(key).digest("hex");
  }

  async function isolatedApiKeyAuthenticate() {
    vi.resetModules();
    const { pool } = createPgMemHarness({ seed: false });
    (globalThis as { __SPECFORGE_POOL__?: unknown }).__SPECFORGE_POOL__ = pool;
    const isolated = await import("../../src/generated/middleware/auth.js");
    await pool.query(
      'INSERT INTO "tenants" ("id","name","status","plan","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
      ["tenant-api", "Tenant API", "active", "test", new Date(), new Date()],
    );
    return { pool, authenticate: isolated.authenticate };
  }

  it("verifies a stored unrevoked x-api-key and binds it to the tenant", async () => {
    const { pool, authenticate: isolatedAuthenticate } = await isolatedApiKeyAuthenticate();
    await pool.query(
      'INSERT INTO "api_keys" ("id","tenant_id","hash","created_at","revoked_at") VALUES ($1,$2,$3,$4,$5)',
      ["key-1", "tenant-api", apiKeyHash("psk_live_valid"), new Date(), null],
    );

    const r = { headers: { "x-api-key": "psk_live_valid" } };
    await isolatedAuthenticate(r as any, ["apiKeyAuth"]);

    expect((r as any).auth).toMatchObject({
      scheme: "apiKeyAuth",
      schemes: ["apiKeyAuth"],
      apiKeyId: "key-1",
      subject: "api_key:key-1",
      tenantId: "tenant-api",
      role: "researcher",
      roles: ["researcher"],
    });
  });

  it("rejects a revoked x-api-key", async () => {
    const { pool, authenticate: isolatedAuthenticate } = await isolatedApiKeyAuthenticate();
    await pool.query(
      'INSERT INTO "api_keys" ("id","tenant_id","hash","created_at","revoked_at") VALUES ($1,$2,$3,$4,$5)',
      ["key-revoked", "tenant-api", apiKeyHash("psk_live_revoked"), new Date(), new Date()],
    );

    await expect(isolatedAuthenticate({ headers: { "x-api-key": "psk_live_revoked" } } as any, ["apiKeyAuth"]))
      .rejects.toMatchObject({ errorClass: "unauthorized" });
  });
});
