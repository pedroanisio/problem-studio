// Self-service identity + tenant self-service settings (ADR-0018).
//
// The system's identity posture stays DELEGATED — bearer tokens verified by
// the existing middleware — but the server can now mint them for users who
// register here. Registration provisions a personal tenant (owner membership)
// so a fresh registrant drives the data plane with zero operator involvement.
// Passwords are stored as scrypt hashes only; login failures are
// indistinguishable between unknown-email and wrong-password (no enumeration).
//
// /tenant/* is the IDENTITY-BOUND self-service surface: bearer-only by design
// (an x-api-key names a tenant, not a person — it must not manage the
// credentials it is one of), always scoped to the ACTING tenant from the
// token, reusing the ops-admin machinery's serializers and secret discipline
// (env var NAMES, never secrets; raw API key shown exactly once at mint).
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHmac } from "node:crypto";
import { promisify } from "node:util";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { currentDb, withCurrentTransaction } from "../../generated/db.js";
import { apiKeys, memberships, tenantModelConfigs, tenants, users } from "../../generated/db/schema.js";
import { authenticate, generateApiKey } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { openapi } from "../../generated/openapi.js";
import { Errors } from "../errors/factories.js";
import { validationErrorFromZod } from "../errors/validation.js";
import {
  ModelServiceParam,
  serializeApiKey,
  serializeTenantModelConfig,
  tenantModelConfigBody,
} from "../tenancy/routes.js";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const ANY = (value: unknown) => value as any;

const TOKEN_TTL_S = 12 * 60 * 60;
const INVALID_CREDENTIALS = "invalid credentials"; // identical for unknown email and wrong password

const registerBody = z
  .object({
    email: z.string().email().max(320),
    password: z.string().min(10).max(1024),
    name: z.string().min(1).max(240),
  })
  .strict();

const loginBody = z.object({ email: z.string().email().max(320), password: z.string().min(1).max(1024) }).strict();

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const derived = await scryptAsync(password, Buffer.from(salt, "base64url"), 64);
  const expected = Buffer.from(hash, "base64url");
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/** Mint the standard local bearer the middleware already verifies. */
function mintToken(userId: string, tenantId: string, email: string): string {
  const secret = process.env.AUTH_ACCESS_TOKEN_SECRET;
  if (!secret) throw Errors.internalError("AUTH_ACCESS_TOKEN_SECRET is not configured; cannot mint sessions");
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      tenant_id: tenantId,
      email,
      role: "admin",
      roles: ["researcher", "admin"],
      exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_S,
    }),
  ).toString("base64url");
  const sig = createHmac("sha256", secret).update(`local.${payload}`).digest("hex");
  return `local.${payload}.${sig}`;
}

function serializeUser(row: Record<string, unknown>): Record<string, unknown> {
  return { id: row.id, email: row.email, name: row.name };
}

async function register(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  rateLimit(req, reply);
  const parsed = registerBody.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  const email = parsed.data.email.toLowerCase();

  const db = currentDb();
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) {
    throw Errors.duplicateResource(`an account already exists for ${email}`, email);
  }

  const now = new Date();
  const userId = randomUUID();
  const tenantId = `t-${userId.slice(0, 8)}`;
  const passwordHash = await hashPassword(parsed.data.password);

  const user = await withCurrentTransaction(async (tx) => {
    await tx.insert(tenants).values({ id: tenantId, name: `${parsed.data.name} (personal)`, createdAt: now, updatedAt: now });
    await tx
      .insert(memberships)
      .values({ id: randomUUID(), tenantId, userId, role: "admin", createdAt: now, updatedAt: now });
    const rows = await tx
      .insert(users)
      .values({ id: userId, tenantId, email, name: parsed.data.name, passwordHash, createdAt: now, updatedAt: now })
      .returning();
    await enqueueEvent("UserRegistered", { userId, tenantId, email }, tenantId, tx);
    return rows[0] as Record<string, unknown>;
  });

  reply.code(201);
  return { user: serializeUser(user), tenantId, token: mintToken(userId, tenantId, email) };
}

async function login(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  rateLimit(req, reply);
  const parsed = loginBody.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  const email = parsed.data.email.toLowerCase();

  const rows = await currentDb().select().from(users).where(eq(users.email, email)).limit(1);
  const user = rows[0] as Record<string, unknown> | undefined;
  // Verify against a real hash even when the user is unknown so the two paths
  // cost the same and answer the same.
  const stored = (user?.passwordHash as string | undefined) ?? (await hashPassword(randomUUID()));
  const ok = await verifyPassword(parsed.data.password, stored);
  if (!user || !ok) throw Errors.unauthorized(INVALID_CREDENTIALS);

  reply.code(200);
  return {
    user: serializeUser(user),
    tenantId: user.tenantId,
    token: mintToken(String(user.id), String(user.tenantId), email),
  };
}

/** Bearer identity with a user row behind it (self-service surface gate). */
async function requireUserIdentity(req: FastifyRequest, reply: FastifyReply): Promise<Record<string, unknown>> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  const sub = (req.auth as { id?: unknown } | undefined)?.id;
  const rows = await currentDb()
    .select()
    .from(users)
    .where(eq(users.id, String(sub ?? "")))
    .limit(1);
  if (!rows[0]) throw Errors.unauthorized("this surface requires a registered user identity");
  return rows[0] as Record<string, unknown>;
}

async function me(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const user = await requireUserIdentity(req, reply);
  reply.code(200);
  return { user: serializeUser(user), tenantId: user.tenantId, roles: ["researcher", "admin"] };
}

// ── Tenant self-service (acting tenant from the token, always) ──────────────

async function listOwnModelConfigs(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const user = await requireUserIdentity(req, reply);
  const rows = await currentDb()
    .select()
    .from(tenantModelConfigs)
    .where(eq(tenantModelConfigs.tenantId, String(user.tenantId)));
  reply.code(200);
  return { items: (rows as Record<string, unknown>[]).map(serializeTenantModelConfig) };
}

async function upsertOwnModelConfig(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const user = await requireUserIdentity(req, reply);
  const tenantId = String(user.tenantId);
  const service = ModelServiceParam.safeParse((req.params as { service?: string }).service ?? "");
  if (!service.success) {
    throw Errors.validationFailed("tenant model service must be canonical_extractor, owl_reasoner, doc_ray or scrapper");
  }
  const parsed = tenantModelConfigBody.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  const row = await withCurrentTransaction(async (tx) => {
    const existing = await tx
      .select()
      .from(tenantModelConfigs)
      .where(and(eq(tenantModelConfigs.tenantId, tenantId), eq(tenantModelConfigs.service, service.data)))
      .limit(1);
    const now = new Date();
    const mutable = {
      endpointUrl: parsed.data.endpointUrl,
      apiKeyEnvVar: parsed.data.apiKeyEnvVar ?? null,
      authHeaderName: parsed.data.authHeaderName,
      enabled: parsed.data.enabled,
      updatedAt: now,
    };
    const rows = existing[0]
      ? await tx.update(tenantModelConfigs).set(mutable).where(eq(tenantModelConfigs.id, ANY(existing[0]).id)).returning()
      : await tx
          .insert(tenantModelConfigs)
          .values({ id: randomUUID(), tenantId, service: service.data, createdAt: now, ...mutable })
          .returning();
    await enqueueEvent("TenantModelConfigChanged", { tenantId, service: service.data, byUserId: user.id }, tenantId, tx);
    return rows[0] as Record<string, unknown>;
  });
  reply.code(200);
  return serializeTenantModelConfig(row);
}

const selfIssueKeyBody = z.object({ label: z.string().min(1).max(120).optional() }).strict();

async function listOwnApiKeys(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const user = await requireUserIdentity(req, reply);
  const rows = await currentDb()
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.tenantId, String(user.tenantId)))
    .orderBy(desc(apiKeys.createdAt))
    .limit(200);
  reply.code(200);
  return { items: (rows as Record<string, unknown>[]).map((r) => serializeApiKey(r)) };
}

async function issueOwnApiKey(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const user = await requireUserIdentity(req, reply);
  const tenantId = String(user.tenantId);
  const parsed = selfIssueKeyBody.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  const minted = generateApiKey();
  const now = new Date();
  const row = await withCurrentTransaction(async (tx) => {
    const rows = await tx
      .insert(apiKeys)
      .values({ id: randomUUID(), tenantId, hash: minted.hash, prefix: minted.prefix, label: parsed.data.label ?? null, createdAt: now })
      .returning();
    await enqueueEvent("TenantApiKeyIssued", { tenantId, apiKeyId: ANY(rows[0]).id, prefix: minted.prefix }, tenantId, tx);
    return rows[0] as Record<string, unknown>;
  });
  reply.code(201);
  return serializeApiKey(row, { raw: minted.raw });
}

async function revokeOwnApiKey(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const user = await requireUserIdentity(req, reply);
  const tenantId = String(user.tenantId);
  const keyId = String((req.params as { keyId?: string }).keyId ?? "");
  const now = new Date();
  const rows = await ANY(currentDb())
    .update(apiKeys)
    .set({ revokedAt: now })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.tenantId, tenantId)))
    .returning();
  if (!rows[0]) throw Errors.notFound({ resource: "ApiKey", id: keyId });
  await enqueueEvent("TenantApiKeyRevoked", { tenantId, apiKeyId: keyId }, tenantId, currentDb());
  reply.code(200);
  return serializeApiKey(rows[0] as Record<string, unknown>);
}

function injectOpenApi(): void {
  const paths = (openapi as { paths: Record<string, unknown> }).paths;
  const components = (openapi as { components: { schemas: Record<string, unknown> } }).components.schemas;
  components["AuthSession"] = {
    type: "object",
    required: ["user", "tenantId", "token"],
    properties: {
      user: {
        type: "object",
        required: ["id", "email", "name"],
        properties: {
          id: { type: "string" },
          email: { type: "string", format: "email", "x-pii": true },
          name: { type: "string", "x-pii": true },
        },
      },
      tenantId: { type: "string" },
      token: { type: "string", description: "Bearer token for the data plane; never persisted server-side." },
    },
  };
  const anonymous: unknown[] = []; // security: [] — explicitly public
  paths["/auth/register"] = {
    post: {
      operationId: "RegisterUser",
      summary: "Self-service registration: user + personal tenant + auto-login token",
      description:
        "ADR-0018. Creates the user (scrypt hash only), provisions a personal tenant with an owner " +
        "membership, and returns an auto-login bearer token. Duplicate email is 409. The data plane " +
        "accepts the token immediately.",
      tags: ["Auth"],
      security: anonymous,
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["email", "password", "name"],
              properties: {
                email: { type: "string", format: "email", "x-pii": true },
                password: { type: "string", minLength: 10, writeOnly: true },
                name: { type: "string", "x-pii": true },
              },
              additionalProperties: false,
            },
          },
        },
      },
      responses: {
        "201": { description: "Registered", content: { "application/json": { schema: { $ref: "#/components/schemas/AuthSession" } } } },
        "409": { description: "Email already registered" },
        "422": { description: "Malformed email / short password" },
      },
    },
  };
  paths["/auth/login"] = {
    post: {
      operationId: "LoginUser",
      summary: "Exchange credentials for a bearer token",
      description: "Unknown email and wrong password answer identically (401; no account enumeration).",
      tags: ["Auth"],
      security: anonymous,
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["email", "password"],
              properties: {
                email: { type: "string", format: "email", "x-pii": true },
                password: { type: "string", writeOnly: true },
              },
              additionalProperties: false,
            },
          },
        },
      },
      responses: {
        "200": { description: "Session", content: { "application/json": { schema: { $ref: "#/components/schemas/AuthSession" } } } },
        "401": { description: "Invalid credentials" },
      },
    },
  };
  const bearerOnly = [{ bearerAuth: [] }];
  paths["/auth/me"] = {
    get: {
      operationId: "GetAuthenticatedUser",
      summary: "The registered identity behind the bearer token",
      tags: ["Auth"],
      security: bearerOnly,
      responses: { "200": { description: "Identity" }, "401": { description: "No registered user identity" } },
    },
  };
  paths["/tenant/model-configs"] = {
    get: {
      operationId: "ListOwnModelConfigs",
      summary: "The acting tenant's external service configs",
      tags: ["TenantSelfService"],
      security: bearerOnly,
      responses: { "200": { description: "Configs (secret env var names never included)" } },
    },
  };
  paths["/tenant/model-configs/{service}"] = {
    put: {
      operationId: "UpsertOwnModelConfig",
      summary: "Configure an external service endpoint for the ACTING tenant",
      description:
        "Self-service twin of the ops-admin surface: same body, same secret discipline (the API stores " +
        "an env var NAME, never a secret), scoped to the token's tenant. Services: canonical_extractor, " +
        "owl_reasoner, doc_ray, scrapper.",
      tags: ["TenantSelfService"],
      security: bearerOnly,
      parameters: [
        { name: "service", in: "path", required: true, schema: { type: "string", enum: ["canonical_extractor", "owl_reasoner", "doc_ray", "scrapper"] } },
      ],
      requestBody: {
        required: true,
        content: { "application/json": { schema: { $ref: "#/components/schemas/TenantModelConfigWrite" } } },
      },
      responses: { "200": { description: "Upserted config" }, "422": { description: "Unknown service or malformed body" } },
    },
  };
  components["TenantModelConfigWrite"] ??= {
    type: "object",
    required: ["endpointUrl"],
    properties: {
      endpointUrl: { type: "string", format: "uri" },
      apiKeyEnvVar: { type: "string", description: "ENV VAR NAME holding the secret on the server — never the secret." },
      authHeaderName: { type: "string", default: "authorization" },
      enabled: { type: "boolean", default: true },
    },
    additionalProperties: false,
  };
  paths["/tenant/api-keys"] = {
    get: {
      operationId: "ListOwnApiKeys",
      summary: "The acting tenant's API keys (never the raw secret)",
      tags: ["TenantSelfService"],
      security: bearerOnly,
      responses: { "200": { description: "Keys" } },
    },
    post: {
      operationId: "IssueOwnApiKey",
      summary: "Mint an API key for the acting tenant — raw value shown exactly once",
      tags: ["TenantSelfService"],
      security: bearerOnly,
      requestBody: {
        required: false,
        content: {
          "application/json": {
            schema: { type: "object", properties: { label: { type: "string" } }, additionalProperties: false },
          },
        },
      },
      responses: { "201": { description: "Key (with one-time raw value)" } },
    },
  };
  paths["/tenant/api-keys/{keyId}/revoke"] = {
    post: {
      operationId: "RevokeOwnApiKey",
      summary: "Revoke one of the acting tenant's API keys",
      tags: ["TenantSelfService"],
      security: bearerOnly,
      parameters: [{ name: "keyId", in: "path", required: true, schema: { type: "string" } }],
      responses: { "200": { description: "Revoked key" }, "404": { description: "Unknown key (or another tenant's)" } },
    },
  };
}

export function registerAuthRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  app.post("/auth/register", register);
  app.post("/auth/login", login);
  app.get("/auth/me", me);
  app.get("/tenant/model-configs", listOwnModelConfigs);
  app.put("/tenant/model-configs/:service", upsertOwnModelConfig);
  app.get("/tenant/api-keys", listOwnApiKeys);
  app.post("/tenant/api-keys", issueOwnApiKey);
  app.post("/tenant/api-keys/:keyId/revoke", revokeOwnApiKey);
  injectOpenApi();
}
