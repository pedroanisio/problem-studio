// shared HTTP test harness (boots emitted buildApp atop pg-mem)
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
import { getTableColumns, getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as schema from "../../src/generated/db/schema.js";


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

// Map a Drizzle SQL type to a pg-mem-friendly column type. pg-mem has no native
// enum type, so pgEnum columns (whose getSQLType() returns the enum name) and
// anything unrecognized bootstrap as TEXT; values round-trip as strings.
function mapSqlType(t: string): string {
  const lower = t.toLowerCase();
  const isArray = lower.endsWith("[]");
  const base = (isArray ? lower.slice(0, -2) : lower).trim();
  let s: string;
  if (base.startsWith("text") || base.startsWith("varchar") || base.startsWith("char") || base === "uuid") s = "TEXT";
  else if (base.startsWith("int") || base === "serial" || base === "bigserial" || base === "smallint") s = "INTEGER";
  else if (base.startsWith("numeric") || base.startsWith("decimal") || base.startsWith("real") || base.startsWith("double")) s = "NUMERIC";
  else if (base.startsWith("bool")) s = "BOOLEAN";
  else if (base.startsWith("timestamp")) s = "TIMESTAMPTZ";
  else if (base.startsWith("date")) s = "DATE";
  else if (base.startsWith("json")) s = "JSONB";
  else s = "TEXT";
  return isArray ? `${s}[]` : s;
}

// Honor simple literal column defaults so Drizzle's `default` keyword (emitted
// for omitted has-default columns, e.g. claims.lifecycleStatus → "asserted")
// resolves to the right value in pg-mem. SQL defaults (defaultNow) and absent
// defaults fall back to NULL — columns are created nullable so omitted inserts
// never fail on a NOT NULL we did not model.
function literalDefault(col: { default?: unknown }): string {
  const d = col.default;
  if (typeof d === "string") return ` DEFAULT '${d.replace(/'/g, "''")}'`;
  if (typeof d === "number") return ` DEFAULT ${d}`;
  if (typeof d === "boolean") return ` DEFAULT ${d ? "TRUE" : "FALSE"}`;
  return " DEFAULT NULL";
}

// Build the pg-mem schema directly from the Drizzle table metadata. This is
// robust to pgEnum / numeric(p,s) / array / timestamptz columns and to literal
// defaults — the prior regex bootstrap silently dropped enum columns (→ "missing
// column" 500s) and lost array-ness and defaults. FK/CHECK constraints are
// intentionally NOT modeled: pg-mem need not enforce referential integrity for
// route tests, and omitting them lets cross-table fixtures insert freely.
function buildTablesFromSchema() {
  const mem = newDb({ autoCreateForeignKeyIndices: true });
  const tables: Array<{ name: string; cols: Array<{ name: string; sqlType: string }> }> = [];
  for (const value of Object.values(schema as Record<string, unknown>)) {
    if (!is(value, PgTable)) continue;
    const name = getTableName(value);
    const columns = getTableColumns(value);
    const cols: Array<{ name: string; sqlType: string }> = [];
    const defs: string[] = [];
    for (const col of Object.values(columns) as Array<{ name: string; getSQLType: () => string; default?: unknown }>) {
      const sqlType = mapSqlType(col.getSQLType());
      cols.push({ name: col.name, sqlType });
      defs.push(`"${col.name}" ${sqlType}${literalDefault(col)}`);
    }
    if (cols.length === 0) continue;
    try {
      mem.public.none(`CREATE TABLE "${name}" (${defs.join(", ")});`);
      tables.push({ name, cols });
    } catch {
      // best-effort; skip tables pg-mem cannot model
    }
  }
  return { mem, tables };
}

function applyReferentialForeignKeys(mem: ReturnType<typeof newDb>): void {
  const statements = [
    `CREATE UNIQUE INDEX IF NOT EXISTS "directions_problem_direction_id_uidx"
     ON "directions" ("problem_id", "direction_id");`,
    `ALTER TABLE "proposed_trials"
     ADD CONSTRAINT "proposed_trials_direction_fk"
     FOREIGN KEY ("problem_id", "direction_id")
     REFERENCES "directions" ("problem_id", "direction_id")
     ON DELETE RESTRICT;`,
    `ALTER TABLE "trials"
     ADD CONSTRAINT "trials_discharges_direction_fk"
     FOREIGN KEY ("problem_id", "discharges")
     REFERENCES "directions" ("problem_id", "direction_id")
     ON DELETE SET NULL;`,
  ];
  for (const statement of statements) {
    mem.public.none(statement);
  }
}

function patchArrayMode(pool: any): void {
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
}

export function createPgMemHarness(options: { modelForeignKeys?: boolean; seed?: boolean } = {}): {
  mem: ReturnType<typeof newDb>;
  tables: Array<{ name: string; cols: Array<{ name: string; sqlType: string }> }>;
  pool: any;
} {
  const { mem, tables } = buildTablesFromSchema();
  if (options.modelForeignKeys) applyReferentialForeignKeys(mem);
  if (options.seed !== false) seedFixtures(mem, tables);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  patchArrayMode(pool);
  return { mem, tables, pool };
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
  seedReferenceRoots(mem);
}

function seedReferenceRoots(mem: any): void {
  const now = "2026-01-01T00:00:00.000Z";
  const statements = [
    `INSERT INTO "problems" ("id","title","domain","target","problem_verdict","verdict_confidence","created_at","updated_at","version")
     VALUES ('p-idem','Seed problem for idempotency tests','test','test','V:UNA',0,'${now}','${now}',1);`,
    `INSERT INTO "agents" ("id","type","name","status","created_at","updated_at","version")
     VALUES ('agent-1','human','Seed Agent','active','${now}','${now}',1);`,
    `INSERT INTO "agents" ("id","type","name","status","created_at","updated_at","version")
     VALUES ('agent-x','human','Seed Generated Agent','active','${now}','${now}',1);`,
    `INSERT INTO "claims" ("id","problem_id","agent_id","statement","domain_context","kind","quality_status","lifecycle_phase","confidence_level","lifecycle_status","claimed_at","created_at","updated_at","version")
     VALUES ('claim-x','test-id','agent-1','Seed claim for generated evidence tests','test','empirical','ASR','ACT','low','asserted','${now}','${now}','${now}',1);`,
    `INSERT INTO "works" ("id","kind","title","created_at","updated_at","version")
     VALUES ('work-1','journal-article','Seed Work','${now}','${now}',1);`,
  ];
  for (const statement of statements) {
    try {
      mem.public.none(statement);
    } catch {
      // best-effort: the generic seed may already have satisfied a row.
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

      // CR32 (rc5 N5-2 + N5-3): seed one row per table so route tests
      // that assert `not 404` (or `toBe(400) validation_failed` after the
      // M-5 path/body merge) actually find data instead of hitting an
      // empty database.
      const { pool } = createPgMemHarness();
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
        if (typeof payload.tenant_id === "string" && payload.tenant_id.length > 0) {
          const tenantExists = await pool.query('SELECT id FROM "tenants" WHERE id = $1', [payload.tenant_id]);
          if (tenantExists.rows.length === 0) {
            await pool.query(
              'INSERT INTO "tenants" ("id","name","status","plan","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
              [payload.tenant_id, `Harness tenant ${payload.tenant_id}`, "active", "test", new Date(), new Date()],
            );
          }
          if (payload.role !== "ops_admin") {
            const userId = typeof payload.sub === "string" ? payload.sub : "test-subject";
            const allowedRoles = ["admin", "researcher", "viewer"];
            const payloadRoles = Array.isArray(payload.roles) ? payload.roles.filter((role): role is string => typeof role === "string") : [];
            const membershipRole =
              (typeof payload.role === "string" && allowedRoles.includes(payload.role) ? payload.role : undefined) ??
              payloadRoles.find((role) => allowedRoles.includes(role)) ??
              "admin";
            const membershipExists = await pool.query(
              'SELECT id FROM "memberships" WHERE "tenant_id" = $1 AND "user_id" = $2',
              [payload.tenant_id, userId],
            );
            if (membershipExists.rows.length === 0) {
              await pool.query(
                'INSERT INTO "memberships" ("id","tenant_id","user_id","role","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
                [`test-membership-${payload.tenant_id}-${userId}`, payload.tenant_id, userId, membershipRole, new Date(), new Date()],
              );
            }
          }
        }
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
