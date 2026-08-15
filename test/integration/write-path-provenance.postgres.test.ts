// A3 — write-path provenance, proved against REAL Postgres.
//
// The unit suite runs on pg-mem, which supports neither triggers nor
// `current_setting`. So the application-level stamp is all that runs there, and
// an application-level stamp is ADVISORY: a writer that sets its own provenance
// provides none. The claim this migration actually makes — that a row written
// outside the API is identifiable as such — is only testable where the trigger
// exists, so proving it on pg-mem would be theatre.
//
//   REAL_POSTGRES_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres \
//     npx vitest run test/integration/write-path-provenance.postgres.test.ts
import { createHmac, randomUUID } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

import { describeRealPostgres, realPostgresUrl } from "../_helpers/real-postgres.js";

const TEST_AUTH_SECRET = "problem-studio-route-harness-secret";

function databaseUrlFor(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

const quoteIdentifier = (value: string) => `"${value.replaceAll('"', '""')}"`;

function signLocalBearer(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", TEST_AUTH_SECRET).update(`local.${body}`).digest("hex");
  return `local.${body}.${signature}`;
}

describeRealPostgres("A3 — a row written outside the API is identifiable", () => {
  const baseUrl = realPostgresUrl as string;
  const databaseName = `problem_studio_wpath_${randomUUID().replaceAll("-", "")}`;
  let databaseUrl: string;
  let pool: Pool;
  let app: any;
  let headers: Record<string, string>;
  let priorSkipAppRole: string | undefined;
  let problemId: string;
  let agentId: string;

  beforeAll(async () => {
    const adminPool = new Pool({ connectionString: databaseUrlFor(baseUrl, "postgres"), max: 1 });
    await adminPool.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    await adminPool.end();
    databaseUrl = databaseUrlFor(baseUrl, databaseName);

    const migrationPool = new Pool({ connectionString: databaseUrl, max: 1 });
    await migrate(drizzle(migrationPool), { migrationsFolder: "./drizzle" });
    await migrationPool.end();

    priorSkipAppRole = process.env.SPECFORGE_SKIP_APP_ROLE;
    process.env.SPECFORGE_SKIP_APP_ROLE = "1";
    process.env.AUTH_ACCESS_TOKEN_SECRET = TEST_AUTH_SECRET;
    delete process.env.JWKS_URI;
    delete process.env.OIDC_ISSUER_URL;
    delete process.env.OAUTH_AUDIENCE;

    pool = new Pool({ connectionString: databaseUrl, max: 10 });
    (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__ = pool;

    const now = new Date();
    await pool.query(
      'INSERT INTO "tenants" ("id","name","status","plan","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
      ["t-wpath", "Write-path tenant", "active", "test", now, now],
    );
    await pool.query(
      'INSERT INTO "memberships" ("id","tenant_id","user_id","role","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
      ["m-wpath", "t-wpath", "u-wpath", "admin", now, now],
    );

    const mod = await import("../../src/generated/buildApp.js");
    app = await mod.buildApp({ log: false, pool });
    await app.ready();

    const iat = Math.floor(Date.now() / 1000);
    headers = {
      authorization:
        "Bearer " +
        signLocalBearer({
          sub: "u-wpath",
          tenant_id: "t-wpath",
          role: "researcher",
          roles: ["researcher", "admin"],
          iat,
          exp: iat + 3600,
        }),
    };

    problemId = (
      await app.inject({
        method: "POST",
        url: "/problems",
        headers,
        payload: { title: "write path", domain: "prov", target: "t" },
      })
    ).json().id;
    agentId = (
      await app.inject({
        method: "POST",
        url: "/agents",
        headers,
        payload: { name: "wpath-agent", type: "ai_model" },
      })
    ).json().id;
  }, 60_000);

  afterAll(async () => {
    if (priorSkipAppRole === undefined) delete process.env.SPECFORGE_SKIP_APP_ROLE;
    else process.env.SPECFORGE_SKIP_APP_ROLE = priorSkipAppRole;
    await app?.close();
    await pool?.end();
    delete (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__;
    const adminPool = new Pool({ connectionString: databaseUrlFor(baseUrl, "postgres"), max: 1 });
    await adminPool.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [databaseName],
    );
    await adminPool.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(databaseName)}`);
    await adminPool.end();
  }, 60_000);

  beforeEach(() => __resetRateLimit());

  const createClaim = async (statement: string) =>
    (
      await app.inject({
        method: "POST",
        url: "/claims",
        headers,
        payload: {
          problemId,
          agentId,
          statement,
          domainContext: "prov",
          kind: "empirical",
          falsifier: "a concrete counterexample would refute this",
        },
      })
    ).json();

  const writePathOf = async (id: string) =>
    (await pool.query('SELECT "write_path" FROM "claims" WHERE "id" = $1', [id])).rows[0]?.write_path;

  it("a claim written through the API is stamped 'api'", async () => {
    const claim = await createClaim("written through the API");
    expect(await writePathOf(claim.id)).toBe("api");
  });

  it("THE POINT: a claim inserted on a raw connection is stamped 'direct'", async () => {
    // No set_config('app.write_path', …) on this connection, so the trigger has
    // nothing to read and says so. This is the row that used to be
    // indistinguishable from an API write.
    const id = randomUUID();
    const now = new Date();
    await pool.query(
      `INSERT INTO "claims" ("id","tenant_id","problem_id","agent_id","statement","domain_context","kind",
         "quality_status","lifecycle_phase","lifecycle_status","confidence_level","falsifier","created_at","updated_at","version")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [id, "t-wpath", problemId, agentId, "written around the API", "prov", "empirical",
       // ASR, not VRF: A9's backstop refuses an unsupported VRF, and this test
       // is about write-path provenance, not about the evidence law.
       "ASR", "ACT", "asserted", "moderate", "a concrete counterexample would refute this", now, now, 1],
    );

    expect(await writePathOf(id)).toBe("direct");
  });

  it("a direct writer cannot LAUNDER its provenance by supplying 'api'", async () => {
    // The reason the stamp is a BEFORE trigger and not a column default. A
    // writer that can set its own provenance provides none, so the trigger
    // overwrites whatever the row carried with what the session can prove.
    const id = randomUUID();
    const now = new Date();
    await pool.query(
      `INSERT INTO "claims" ("id","tenant_id","problem_id","agent_id","statement","domain_context","kind",
         "quality_status","lifecycle_phase","lifecycle_status","confidence_level","falsifier","write_path","created_at","updated_at","version")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [id, "t-wpath", problemId, agentId, "a laundered claim", "prov", "empirical",
       "ASR", "ACT", "asserted", "moderate", "a concrete counterexample would refute this", "api", now, now, 1],
    );

    expect(await writePathOf(id)).toBe("direct");
  });

  it("an UPDATE from outside re-stamps a row that was written through the API", async () => {
    // The nastier case: the row arrived legitimately and was tampered with
    // afterwards. The trigger fires on UPDATE too, so the row stops claiming a
    // provenance its latest write does not have.
    const claim = await createClaim("legitimate, then tampered with");
    expect(await writePathOf(claim.id)).toBe("api");

    // Any outside write re-stamps; `dirty` is used rather than a status change
    // because A9's backstop would refuse an unsupported promotion, and the
    // subject here is provenance.
    await pool.query('UPDATE "claims" SET "dirty" = true WHERE "id" = $1', [claim.id]);

    expect(await writePathOf(claim.id)).toBe("direct");
  });

  it("the audit table refuses a row that names NEITHER an agent nor a system actor", async () => {
    // `claim_audit_log_declares_one_actor`. Dropping the NOT NULL on
    // changed_by_agent_id would otherwise admit a row recording a change nobody
    // made.
    const claim = await createClaim("audit constraint subject");
    await expect(
      pool.query(
        `INSERT INTO "claim_audit_log" ("id","tenant_id","claim_id","new_quality_status","changed_at")
         VALUES ($1,$2,$3,$4,$5)`,
        [randomUUID(), "t-wpath", claim.id, "OPN", new Date()],
      ),
    ).rejects.toThrow(/claim_audit_log_declares_one_actor/);
  });

  it("the audit table refuses a row that names BOTH an agent and a system actor", async () => {
    // Exclusivity, not merely presence: a row claiming both provenances is a
    // row whose provenance cannot be read.
    const claim = await createClaim("audit exclusivity subject");
    await expect(
      pool.query(
        `INSERT INTO "claim_audit_log" ("id","tenant_id","claim_id","new_quality_status","changed_by_agent_id","system_actor","changed_at")
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [randomUUID(), "t-wpath", claim.id, "OPN", agentId, "sweep", new Date()],
      ),
    ).rejects.toThrow(/claim_audit_log_declares_one_actor/);
  });

  it("the audit table refuses a row that records NO transition on either axis", async () => {
    // `claim_audit_log_records_a_transition`. Relaxing new_state to nullable
    // would otherwise admit an audit row that says nothing happened.
    const claim = await createClaim("audit axis subject");
    await expect(
      pool.query(
        `INSERT INTO "claim_audit_log" ("id","tenant_id","claim_id","system_actor","changed_at")
         VALUES ($1,$2,$3,$4,$5)`,
        [randomUUID(), "t-wpath", claim.id, "sweep", new Date()],
      ),
    ).rejects.toThrow(/claim_audit_log_records_a_transition/);
  });

  it("still accepts a legal system-derived audit row", async () => {
    // The constraints must admit what A3 actually writes, or the sweep breaks
    // in production and passes on pg-mem.
    const claim = await createClaim("legal audit row subject");
    await expect(
      pool.query(
        `INSERT INTO "claim_audit_log" ("id","tenant_id","claim_id","previous_quality_status","new_quality_status","system_actor","law","reason","changed_at")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [randomUUID(), "t-wpath", claim.id, "VRF", "OPN", "sweep", "C2", "justification collapsed", new Date()],
      ),
    ).resolves.toBeTruthy();
  });
});
