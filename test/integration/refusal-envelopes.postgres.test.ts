// TDD (red) — refusals that real Postgres turned into 500s.
//
// Each case below passed on the pg-mem harness and failed on real Postgres,
// because the defect lives in behaviour pg-mem does not implement: triggers,
// real rollback, FK enforcement on every column, and drizzle's error wrapping
// around a real driver.
//
// Exact-hash duplicate create (must be 409, and its audit row must survive):
//   1. The exact_hash audit row names the REFUSED candidate as its source_id.
//      That id was never inserted, so `stamp_deduplication_result_tenant_id`
//      (drizzle/0022) found no source row and RAISEd. The 409 became a 500.
//   2. Even with the stamp fixed, the audit was written inside the request
//      transaction, which rolls back on the 409. Product-definition §7.1's
//      record of *why* a write was refused disappeared with the refusal.
//
// Dangling FK reference (must be 422 ER:REF create_referent):
//   3. drizzle-orm wraps every driver error in a DrizzleQueryError with the pg
//      error on `cause`. The 23503 → reference_not_found translator read `code`
//      off the wrapper, so no FK violation was ever translated.
//
//   REAL_POSTGRES_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres \
//     npx vitest run test/integration/refusal-envelopes.postgres.test.ts
import { createHmac, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

import { describeRealPostgres, realPostgresUrl } from "../_helpers/real-postgres.js";
import { migrateFreshDatabase } from "../_helpers/migrate-fresh-database.js";

const TEST_AUTH_SECRET = "problem-studio-route-harness-secret";
const TENANT = "t-dedup";

function databaseUrlFor(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function signLocalBearer(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", TEST_AUTH_SECRET).update(`local.${body}`).digest("hex");
  return `local.${body}.${signature}`;
}

/** One transaction as the least-privilege app role, so RLS applies (the
 *  migration user is a superuser and bypasses it). */
async function asAppRole<T>(pool: Pool, tenantId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE problem_studio_app");
    await client.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.role', '', true)", [tenantId]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const INSERT_EXACT_HASH = `INSERT INTO "deduplication_results"
   ("id","tenant_id","source_table","source_id","target_id","match_type","confidence",
    "checked_at","checked_by_method","shacl_violation","human_review_required","metadata")
 VALUES ($1,$2,'claims',$3,$4,'exact_hash',1.00,now(),'hash_v1',false,false,'{}'::jsonb)
 RETURNING "tenant_id"`;

describeRealPostgres("refusals on real Postgres are envelopes, not 500s", () => {
  const baseUrl = realPostgresUrl as string;
  const databaseName = `problem_studio_dedup_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool;
  let app: any;
  let headers: Record<string, string>;
  let priorSkipAppRole: string | undefined;

  beforeAll(async () => {
    const adminPool = new Pool({ connectionString: databaseUrlFor(baseUrl, "postgres"), max: 1 });
    await adminPool.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    await adminPool.end();
    const databaseUrl = databaseUrlFor(baseUrl, databaseName);

    await migrateFreshDatabase(databaseUrl);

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
      [TENANT, "Dedup tenant", "active", "test", now, now],
    );
    await pool.query(
      'INSERT INTO "memberships" ("id","tenant_id","user_id","role","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
      ["m-dedup", TENANT, "u-dedup", "admin", now, now],
    );

    const mod = await import("../../src/generated/buildApp.js");
    app = await mod.buildApp({ log: false, pool });
    await app.ready();

    const iat = Math.floor(Date.now() / 1000);
    headers = {
      authorization:
        "Bearer " +
        signLocalBearer({
          sub: "u-dedup",
          tenant_id: TENANT,
          role: "researcher",
          roles: ["researcher", "admin"],
          iat,
          exp: iat + 3600,
        }),
    };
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

  const send = (method: "POST" | "PATCH", url: string, payload: unknown) =>
    app.inject({ method, url, headers, payload });
  const post = (url: string, payload: unknown) => send("POST", url, payload);

  const statement = "Every even integer greater than two is a sum of two primes.";
  let seeded: Promise<{ problemId: string; agentId: string; claimId: string }> | undefined;
  /** One problem, agent and claim, shared by every case (created once). */
  function fixture() {
    seeded ??= (async () => {
      const problem = (await post("/problems", { title: "refusals", domain: "dedup", target: "t" })).json();
      const agent = (await post("/agents", { name: "refusal-agent", type: "ai_model" })).json();
      const created = await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement,
        domainContext: "dedup",
        kind: "empirical",
        falsifier: "an even integer above two with no two-prime decomposition",
      });
      expect(created.statusCode, created.body).toBe(201);
      return { problemId: problem.id as string, agentId: agent.id as string, claimId: created.json().id as string };
    })();
    return seeded;
  }

  function expectReferenceRefusal(res: { statusCode: number; body: string; json: () => any }, path: string) {
    expect(res.statusCode, res.body).toBe(422);
    const body = res.json();
    expect(body.code).toBe("ER:REF");
    expect(body.remediation.action).toBe("create_referent");
    expect(body.violations[0].path).toBe(path);
    return body;
  }

  it("exact-hash duplicate: 409 naming the existing claim, and the exact_hash audit row survives", async () => {
    const { problemId, agentId, claimId } = await fixture();

    // A whitespace/case variant has the same canonical form.
    const dup = await post("/claims", {
      problemId,
      agentId,
      statement: "  every even integer greater than two is a sum of two PRIMES. ",
      domainContext: "dedup",
      kind: "empirical",
      falsifier: "an even integer above two with no two-prime decomposition",
    });
    expect(dup.statusCode, dup.body).toBe(409);
    expect(dup.json().title).toBe("duplicate_resource");
    expect(dup.json().remediation).toMatchObject({ action: "use_existing", id: claimId });

    const audit = await pool.query(
      `SELECT "tenant_id", "source_table", "source_id", "target_id"
         FROM "deduplication_results"
        WHERE "match_type" = 'exact_hash' AND "target_id" = $1`,
      [claimId],
    );
    expect(audit.rows).toHaveLength(1);
    const row = audit.rows[0];
    expect(row.source_table).toBe("claims");
    expect(row.tenant_id).toBe(TENANT); // stamped from the existing row, not the caller
    expect(row.source_id).not.toBe(claimId); // the refused candidate
    const candidate = await pool.query('SELECT 1 FROM "claims" WHERE "id" = $1', [row.source_id]);
    expect(candidate.rowCount).toBe(0); // the refusal wrote no claim
  });

  it("exact-hash stamp: a caller-supplied tenant is never trusted when source and target are both missing", async () => {
    await expect(pool.query(INSERT_EXACT_HASH, [randomUUID(), TENANT, randomUUID(), randomUUID()])).rejects.toThrow(
      /tenant stamp source not found/,
    );
  });

  it("exact-hash stamp under RLS: the target fallback sees only the writer's own tenant", async () => {
    const { claimId } = await fixture();

    // Own tenant: the target is visible, and its tenant is stamped.
    const own = await asAppRole(pool, TENANT, (c) =>
      c.query(INSERT_EXACT_HASH, [randomUUID(), TENANT, randomUUID(), claimId]),
    );
    expect(own.rows[0].tenant_id).toBe(TENANT);

    // Another tenant naming this tenant's claim as target: RLS hides the row, so
    // the fallback finds nothing and the stamp refuses — even when the caller
    // claims the target's tenant outright.
    await expect(
      asAppRole(pool, "t-intruder", (c) => c.query(INSERT_EXACT_HASH, [randomUUID(), TENANT, randomUUID(), claimId])),
    ).rejects.toThrow(/tenant stamp source not found/);
  });

  it("STRICT reference: PATCH a session with an unknown resumptionId is 422, not 500", async () => {
    const { problemId, agentId } = await fixture();
    const session = await post("/frame-sessions", {
      problemId,
      agentId,
      formalizationLevel: "FL-2",
      startedAt: new Date().toISOString(),
    });
    expect(session.statusCode, session.body).toBe(201);

    const missing = randomUUID();
    const res = await send("PATCH", `/frame-sessions/${session.json().id}`, { resumptionId: missing });
    const body = expectReferenceRefusal(res, "/resumptionId");
    expect(body.remediation).toMatchObject({ resource: "resumptions", businessKey: missing });
  });

  it("FK backstop: a dangling FK the gate lets through is translated from the REAL driver error", async () => {
    // Evidence.workId is declared ADVISORY, so the gate admits an unknown id and
    // only the database FK refuses it. This is the one path where the wrapped
    // driver error itself must be translated; if the wrapper's shape changes,
    // only this case notices.
    const { problemId, agentId, claimId } = await fixture();
    const missingWork = randomUUID();
    const res = await post("/evidence", {
      problemId,
      claimId,
      supports: true,
      kind: "citation",
      evidenceType: "E:REF",
      addedByAgentId: agentId,
      addedAt: new Date().toISOString(),
      note: "cites a work that was never recorded",
      workId: missingWork,
    });
    const body = expectReferenceRefusal(res, "/workId");
    expect(body.violations[0].value).toBe(missingWork);
  });
});
