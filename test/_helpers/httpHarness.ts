// SPECFORGE:GENERATED — shared HTTP test harness (boots emitted buildApp atop pg-mem)
//
// CR22 (rc4 N-1): the harness spins up an in-process JWKS server, mints
// an RS256 keypair, and exposes `signTestJwt(claims)` so route tests can
// produce a Bearer token the real authenticate() will accept. Pre-fix the
// harness sent "Bearer test-jwt-placeholder" against the real verifier
// and got 401 on every request, so all 15 generated POST route tests
// failed unconditionally.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { newDb } from "pg-mem";
import { generateKeyPair, exportJWK, SignJWT, type KeyLike } from "jose";


/**
 * CR22: in-process JWKS server. Generates an RS256 keypair, serves the
 * public JWK at /.well-known/jwks.json, and sets process.env.JWKS_URI
 * (and per-region variants) before buildApp() initialises auth.ts. The
 * `sign` callback returns Bearer-compatible JWTs route tests can pass
 * to req.inject().
 */
async function startJwksServer(): Promise<{
  url: string;
  privateKey: KeyLike;
  publicJwk: Record<string, unknown>;
  close: () => Promise<void>;
}> {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const publicJwk = await exportJWK(publicKey);
  publicJwk.alg = "RS256";
  publicJwk.use = "sig";
  publicJwk.kid = "test-key-1";
  const jwks = { keys: [publicJwk] };
  const server = http.createServer((req, res) => {
    if (req.url && req.url.endsWith("/.well-known/jwks.json")) {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(jwks));
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const url = "http://127.0.0.1:" + port + "/.well-known/jwks.json";
  return {
    url,
    privateKey,
    publicJwk,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

let __cachedHarness: Promise<{ app: any; pool: any; signTestJwt: (claims?: Record<string, unknown>) => Promise<string> }> | null = null;

function parseColumns(block: string): Array<{ name: string; sqlType: string }> {
  const out: Array<{ name: string; sqlType: string }> = [];
  const lineRe = /(\w+):\s*(text|integer|bigint|numeric|boolean|date|timestamp|uuid|jsonb)\("(\w+)"/g;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(block))) {
    const builder = m[2];
    const dbName = m[3];
    const sqlType =
      builder === "integer" ? "INTEGER" :
      builder === "bigint" ? "BIGINT" :
      builder === "numeric" ? "NUMERIC" :
      builder === "boolean" ? "BOOLEAN" :
      builder === "date" ? "DATE" :
      builder === "timestamp" ? "TIMESTAMPTZ" :
      builder === "jsonb" ? "JSONB" :
      "TEXT";
    out.push({ name: dbName, sqlType });
  }
  return out;
}

function bootstrapPgMem(schemaSource: string) {
  const mem = newDb({ autoCreateForeignKeyIndices: true });
  const tables: Array<{ name: string; cols: Array<{ name: string; sqlType: string }> }> = [];
  const headRe = /export const \w+ = pgTable\("(\w+)",\s*\{/g;
  let head: RegExpExecArray | null;
  while ((head = headRe.exec(schemaSource))) {
    const dbName = head[1];
    const start = head.index + head[0].length;
    let depth = 1;
    let i = start;
    while (i < schemaSource.length && depth > 0) {
      const ch = schemaSource[i];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      i++;
    }
    if (depth !== 0) continue;
    const columnsBlock = schemaSource.slice(start, i - 1);
    const cols = parseColumns(columnsBlock);
    if (cols.length === 0) continue;
    const sql = `CREATE TABLE "${dbName}" (${cols.map((c) => `"${c.name}" ${c.sqlType} DEFAULT NULL`).join(", ")});`;
    try {
      mem.public.none(sql);
      tables.push({ name: dbName, cols });
    } catch {
      // best-effort bootstrap; unsupported tables are skipped
    }
  }
  return { mem, tables };
}

// CR32 (rc5 N5-2): seed one row per pg-mem table whose tenant scope
// matches the test JWT (`tenant_id = "test-tenant_id"`) so route tests
// that assert `not 404` can actually find a row. We populate text/uuid
// columns with `test-<column>` and other types with their zero value.
// This mirrors the route-test path concretization (`:tenant_id` →
// `test-tenant_id`) so the path-supplied id always matches the seeded
// row's id column. Best-effort: any insert that conflicts (e.g., a
// natural FK) is silently skipped — the worst case is the tenant test
// reverts to its prior 404 behavior, not a harness crash.
function seedFixtures(
  mem: any,
  tables: Array<{ name: string; cols: Array<{ name: string; sqlType: string }> }>,
): void {
  const tenantId = "test-tenant_id";
  for (const { name, cols } of tables) {
    const values: Record<string, string | number | boolean | null> = {};
    for (const c of cols) {
      if (c.name === "tenant_id") {
        values[c.name] = tenantId;
      } else if (c.sqlType === "TEXT" || c.sqlType === "UUID") {
        values[c.name] = "test-" + c.name;
      } else if (c.sqlType === "INTEGER" || c.sqlType === "BIGINT" || c.sqlType === "NUMERIC") {
        values[c.name] = c.name === "row_version" ? 1 : 0;
      } else if (c.sqlType === "BOOLEAN") {
        values[c.name] = false;
      } else if (c.sqlType === "DATE" || c.sqlType === "TIMESTAMPTZ") {
        values[c.name] = "1970-01-01";
      } else if (c.sqlType === "JSONB") {
        values[c.name] = "{}";
      } else {
        values[c.name] = null;
      }
    }
    const colNames = cols.map((c) => `"${c.name}"`).join(", ");
    const colVals = cols.map((c) => {
      const v = values[c.name];
      if (v === null) return "NULL";
      if (typeof v === "number") return String(v);
      if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
      // Treat JSONB string as a JSON literal cast.
      if (c.sqlType === "JSONB") return `'${v}'::JSONB`;
      return "'" + String(v).replace(/'/g, "''") + "'";
    }).join(", ");
    try {
      mem.public.none(`INSERT INTO "${name}" (${colNames}) VALUES (${colVals});`);
    } catch {
      // best-effort: skip rows pg-mem can't accept (FK conflicts etc.)
    }
  }
}

export async function getRouteHarness(): Promise<{
  app: any;
  pool: any;
  signTestJwt: (claims?: Record<string, unknown>) => Promise<string>;
}> {
  if (!__cachedHarness) {
    __cachedHarness = (async () => {
      // CR22: start the JWKS server FIRST so process.env.JWKS_URI is set
      // before buildApp() imports auth.ts (which evaluates JWKS_URI at
      // module load).
      const jwksServer = await startJwksServer();
      const TEST_AUDIENCE = "test-audience";
      const TEST_ISSUER = "https://test-issuer.example";
      // Single-bearer specs read JWKS_URI / OAUTH_AUDIENCE / OIDC_ISSUER_URL
      // unsuffixed; multi-bearer specs read JWKS_URI__<NAME> etc. We seed
      // both forms so either generator output works against this harness.
      process.env.JWKS_URI = jwksServer.url;
      process.env.OAUTH_AUDIENCE = TEST_AUDIENCE;
      process.env.OIDC_ISSUER_URL = TEST_ISSUER;
      // Discover any per-region SCHEME_VERIFIERS env vars referenced by
      // the emitted auth.ts so multi-region specs (CR23) also resolve.
      try {
        const authSource = fs.readFileSync(
          path.resolve(process.cwd(), "src/generated/middleware/auth.ts"),
          "utf8",
        );
        const envRefs = new Set(
          [...authSource.matchAll(/JWKS_URI__[A-Z0-9_]+|OAUTH_AUDIENCE__[A-Z0-9_]+|OIDC_ISSUER_URL__[A-Z0-9_]+/g)].map((m) => m[0]),
        );
        for (const name of envRefs) {
          if (name.startsWith("JWKS_URI")) process.env[name] = jwksServer.url;
          else if (name.startsWith("OAUTH_AUDIENCE")) process.env[name] = TEST_AUDIENCE;
          else if (name.startsWith("OIDC_ISSUER_URL")) process.env[name] = TEST_ISSUER;
        }
      } catch {
        // best-effort: if auth.ts doesn't exist (mvp profile) we don't
        // need per-region env vars at all.
      }

      const schemaSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/db/schema.ts"), "utf8");
      const { mem, tables } = bootstrapPgMem(schemaSource);
      // CR32 (rc5 N5-2 + N5-3): seed one row per table so route tests
      // that assert `not 404` (or `toBe(400) validation_failed` after the
      // M-5 path/body merge) actually find data instead of hitting an
      // empty database.
      seedFixtures(mem, tables);
      const { Pool } = mem.adapters.createPg();
      const pool = new Pool();
      const origQuery = pool.query.bind(pool);
      pool.query = async (...args: unknown[]) => {
        let wantArrayMode = false;
        if (args.length > 0 && args[0] && typeof args[0] === "object") {
          const q = args[0] as Record<string, unknown>;
          if (q.types || q.rowMode) {
            wantArrayMode = q.rowMode === "array";
            const { types: _t, rowMode: _r, ...rest } = q;
            args = [rest, ...args.slice(1)];
          }
        }
        const result: any = await origQuery(...(args as [unknown]));
        if (wantArrayMode && Array.isArray(result?.rows) && result.rows.length > 0) {
          const keys = Object.keys(result.rows[0]);
          return {
            ...result,
            fields: keys.map((name: string) => ({ name, dataTypeID: 25 })),
            rows: result.rows.map((r: Record<string, unknown>) => keys.map((k) => r[k])),
          };
        }
        return result;
      };
      (globalThis as { __SPECFORGE_POOL__?: any }).__SPECFORGE_POOL__ = pool;
      const mod = await import("../../src/generated/buildApp.js");
      const app = await mod.buildApp({ log: false, pool });
      await app.ready();

      // CR22: signTestJwt(claims) returns an RS256 JWT signed with the
      // harness's private key, suitable for "Bearer <token>" headers.
      // Default claims include sub/tenant_id/role so RBAC predicates that
      // read principal.role / principal.tenant_id evaluate sensibly.
      const signTestJwt = async (claims: Record<string, unknown> = {}) => {
        const now = Math.floor(Date.now() / 1000);
        const payload = {
          sub: "test-subject",
          tenant_id: "test-tenant",
          role: "tenant_owner",
          iat: now,
          exp: now + 600,
          ...claims,
        };
        return await new SignJWT(payload)
          .setProtectedHeader({ alg: "RS256", kid: "test-key-1" })
          .setIssuer(TEST_ISSUER)
          .setAudience(TEST_AUDIENCE)
          .sign(jwksServer.privateKey);
      };

      return { app, pool, signTestJwt };
    })();
  }
  return __cachedHarness;
}
