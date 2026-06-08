// Auth middleware — scheme verifiers derived from spec

import type { FastifyRequest } from "fastify";
import { jwtVerify, createRemoteJWKSet } from "jose";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Errors } from "../../application/errors/factories.js";

// scheme: bearerAuth (http_bearer)

// CR23 (rc4 H-1): per-scheme verifier configuration. Each spec-declared
// JWT-bearing scheme has its own JWKS_URI / OAUTH_AUDIENCE / OIDC_ISSUER_URL
// env vars. Single-bearer specs keep the legacy unsuffixed names for
// backward compatibility.
const SCHEME_VERIFIERS: Record<string, { jwksEnv: string; audienceEnv: string; issuerEnv: string }> = {
  "bearerAuth": {
    jwksEnv: "JWKS_URI",
    audienceEnv: "OAUTH_AUDIENCE",
    issuerEnv: "OIDC_ISSUER_URL",
  },
};
const SCHEME_JWKS: Record<string, ReturnType<typeof createRemoteJWKSet> | null> = Object.fromEntries(
  Object.entries(SCHEME_VERIFIERS).map(([name, cfg]) => {
    const uri = process.env[cfg.jwksEnv];
    return [name, uri ? createRemoteJWKSet(new URL(uri)) : null];
  }),
);
const localAuthTokenSecret = process.env.AUTH_ACCESS_TOKEN_SECRET || "";
export const APPLICATION_AUTH_SCHEMES = ["bearerAuth", "apiKeyAuth"] as const;
const API_KEY_ROLE = "researcher";

function readRequiredAuthSecret(name: string): string {
  const value = process.env[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error("Missing required auth env var: " + name);
  }
  return value;
}

function readLocalBearer(token: string): Record<string, unknown> | null {
  const bearerSecret = localAuthTokenSecret || readRequiredAuthSecret("AUTH_ACCESS_TOKEN_SECRET");
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [scope, payload, sig] = parts;
  if (scope !== "local") return null;
  const expected = createHmac("sha256", bearerSecret).update(scope + "." + payload).digest("hex");
  const left = Buffer.from(expected);
  const right = Buffer.from(sig);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    const exp = typeof decoded.exp === "number" ? decoded.exp : NaN;
    if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function readApiKey(req: FastifyRequest): string | null {
  const value = req.headers["x-api-key"];
  if (typeof value !== "string" || value.length === 0) return null;
  return value;
}

/** SHA-256 hash of an API key — the only form persisted (the raw key is never stored). */
export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/**
 * Mint a fresh API key. Returns the raw secret (shown to the operator exactly
 * once), a non-secret `prefix` for panel display, and the `hash` to persist.
 */
export function generateApiKey(): { raw: string; prefix: string; hash: string } {
  const raw = `psk_live_${randomBytes(24).toString("base64url")}`;
  return { raw, prefix: raw.slice(0, 16), hash: hashApiKey(raw) };
}

async function lookupApiKey(rawKey: string): Promise<{ id: string; tenantId: string } | null> {
  const [{ and, eq, gt, isNull, or }, { currentDb }, { apiKeys }] = await Promise.all([
    import("drizzle-orm"),
    import("../db.js"),
    import("../db/schema.js"),
  ]);
  const rows = await currentDb()
    .select({ id: apiKeys.id, tenantId: apiKeys.tenantId })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.hash, hashApiKey(rawKey)),
        isNull(apiKeys.revokedAt),
        or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, new Date())),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  // Best-effort last-used stamp for the panel; never blocks or throws into the
  // auth path (api_keys is control-plane, not RLS-scoped).
  Promise.resolve(currentDb().update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.id))).catch(
    () => {},
  );
  return { id: row.id, tenantId: row.tenantId };
}


export interface AuthContext {
  /** Primary scheme that established the auth context. */
  scheme: string;
  /**
   * G7: every scheme that successfully verified for this request. The rbac
   * middleware enforces the spec's combinator (one_of / all_of) against
   * this set — collecting just the first match would silently degrade
   * `combinator: all_of` to `one_of`, the security-relevant defect G7.
   */
  schemes: string[];
  subject?: string;
  id?: string;
  apiKeyId?: string;
  tenantId?: string;
  role?: string;
  roles: string[];
  scopes: string[];
}

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

/**
 * Persist4: authenticate against every spec-declared scheme, not just a
 * hardcoded BearerJWT + AdminApiKey pair. Each verifier branch is generated
 * from ir.authSchemes: api_key schemes match a header against an env-var
 * secret; http_bearer schemes verify a JWT via JWKS.
 */
export async function authenticate(req: FastifyRequest, allowed: readonly string[]) {
  const verified: string[] = [];
  let primary: string = "none";
  let subject: string | undefined;
  let id: string | undefined;
  let apiKeyId: string | undefined;
  let tenantId: string | undefined;
  let role: string | undefined;
  let roles: string[] = [];
  let scopes: string[] = [];


  // BearerJWT (http_bearer / oauth2_code / openid_connect)
  {
    const bearer = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const m = /^Bearer (.+)$/.exec(bearer);
    if (m) {
      let bearerVerified = false;
      // Pick the first allowed scheme whose JWKS env var resolves; with
      // multi-region specs the token's iss claim further pins the choice
      // after a tentative decode (jwtVerify itself enforces issuer match).
      for (const schemeName of allowed) {
        const cfg = SCHEME_VERIFIERS[schemeName];
        if (!cfg) continue;
        const jwksUri = process.env[cfg.jwksEnv];
        if (!jwksUri) continue;
        const jwksReader = SCHEME_JWKS[schemeName] ?? null;
        if (!jwksReader) continue;
        try {
          const { payload } = await jwtVerify(m[1], jwksReader, {
            audience: process.env[cfg.audienceEnv],
            issuer: process.env[cfg.issuerEnv],
            clockTolerance: Number(process.env.JWT_CLOCK_TOLERANCE_S || 60),
          });
          verified.push(schemeName);
          if (primary === "none") primary = schemeName;
          if (typeof payload.sub === "string") subject = payload.sub;
          if (typeof payload.id === "string") id = id || (payload.id as string);
          else if (typeof payload.uid === "string") id = id || (payload.uid as string);
          else if (typeof payload.sub === "string") id = id || (payload.sub as string);
          if (typeof payload.tenant_id === "string") tenantId = tenantId || (payload.tenant_id as string);
          if (typeof payload.role === "string") role = role || (payload.role as string);
          const payloadRoles = Array.isArray(payload.roles) ? (payload.roles as unknown[]).filter((x): x is string => typeof x === "string") : [];
          if (payloadRoles.length > 0 && roles.length === 0) roles = payloadRoles;
          if (!role && roles.length > 0) role = roles[0];
          if (role && roles.length === 0) roles = [role];
          scopes = typeof payload.scope === "string" ? payload.scope.split(" ") : Array.isArray(payload.scopes) ? (payload.scopes as string[]) : [];
          bearerVerified = true;
          break; // first successful verifier wins
        } catch {
          // Wrong issuer / wrong audience / wrong key — try the next
          // allowed scheme. If none verify, verified.length stays 0 and
          // the throw at the bottom of authenticate() runs.
        }
      }
      if (!bearerVerified) {
        const decoded = readLocalBearer(m[1]);
        const localScheme = allowed.find((schemeName) => Boolean(SCHEME_VERIFIERS[schemeName]));
        if (decoded && localScheme) {
          verified.push(localScheme);
          if (primary === "none") primary = localScheme;
          if (typeof decoded.sub === "string") subject = decoded.sub;
          if (typeof decoded.id === "string") id = id || (decoded.id as string);
          else if (typeof decoded.uid === "string") id = id || (decoded.uid as string);
          else if (typeof decoded.sub === "string") id = id || (decoded.sub as string);
          if (typeof decoded.tenant_id === "string") tenantId = tenantId || (decoded.tenant_id as string);
          if (typeof decoded.role === "string") role = role || (decoded.role as string);
          const decodedRoles = Array.isArray(decoded.roles) ? (decoded.roles as unknown[]).filter((x): x is string => typeof x === "string") : [];
          if (decodedRoles.length > 0 && roles.length === 0) roles = decodedRoles;
          if (!role && roles.length > 0) role = roles[0];
          if (role && roles.length === 0) roles = [role];
          scopes = typeof decoded.scope === "string" ? decoded.scope.split(" ") : Array.isArray(decoded.scopes) ? (decoded.scopes as string[]) : [];
        }
      }
    }
  }
  if (allowed.includes("apiKeyAuth")) {
    const rawApiKey = readApiKey(req);
    if (rawApiKey) {
      const apiKey = await lookupApiKey(rawApiKey);
      if (apiKey) {
        verified.push("apiKeyAuth");
        if (primary === "none") primary = "apiKeyAuth";
        apiKeyId = apiKey.id;
        subject = subject || `api_key:${apiKey.id}`;
        id = id || `api_key:${apiKey.id}`;
        tenantId = tenantId || apiKey.tenantId;
        role = role || API_KEY_ROLE;
        if (roles.length === 0) roles = [API_KEY_ROLE];
      }
    }
  }
  if (verified.length === 0) {
    throw Errors.unauthorized("no acceptable credentials presented");
  }
  req.auth = { scheme: primary, schemes: verified, subject, id, apiKeyId, tenantId, role, roles, scopes };
}
