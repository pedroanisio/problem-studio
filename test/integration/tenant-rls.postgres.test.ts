import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const tenantOwnedTables = [
  "problems",
  "agents",
  "works",
  "claims",
  "facts",
  "evidence",
  "citations",
  "quotations",
  "findings",
  "limitations",
  "claim_relationships",
  "clauses",
  "constructions",
  "obstructions",
  "reductions",
  "formal_models",
  "watch_conditions",
  "observations",
  "claim_corrections",
  "frame_sessions",
  "proposed_trials",
  "status_corrections",
  "directions",
  "resumptions",
  "attack_plans",
  "review_patches",
  "tooling_updates",
  "archived_records",
  "trials",
  "gate_records",
  "structural_scans",
  "entity_equivalences",
  "property_equivalences",
  "ontology_axioms",
  "canonical_triple_candidates",
  "reasoning_inferences",
  "studios",
  "questions",
  "sources",
  "problem_fragments",
  "sessions",
  "verifications",
  "disputes",
  "claim_resolutions",
  "claim_audit_log",
  "fact_relationships",
  "deduplication_results",
  "clause_status_updates",
] as const;

const realPostgresUrl = process.env.REAL_POSTGRES_DATABASE_URL;

function databaseUrlFor(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

function maintenanceUrlFor(url: string): string {
  return databaseUrlFor(url, "postgres");
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

async function createMigratedDatabase(baseUrl: string): Promise<{ databaseUrl: string; databaseName: string }> {
  const databaseName = `problem_studio_rls_${randomUUID().replaceAll("-", "")}`;
  const adminPool = new Pool({ connectionString: maintenanceUrlFor(baseUrl), max: 1 });
  await adminPool.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
  await adminPool.end();

  const databaseUrl = databaseUrlFor(baseUrl, databaseName);
  const migrationPool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await migrate(drizzle(migrationPool), { migrationsFolder: "./drizzle" });
  } catch (error) {
    await migrationPool.end();
    await dropDatabase(baseUrl, databaseName);
    throw error;
  } finally {
    if (!migrationPool.ended) {
      await migrationPool.end();
    }
  }

  return { databaseUrl, databaseName };
}

async function dropDatabase(baseUrl: string, databaseName: string): Promise<void> {
  const adminPool = new Pool({ connectionString: maintenanceUrlFor(baseUrl), max: 1 });
  try {
    await adminPool.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [databaseName],
    );
    await adminPool.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(databaseName)}`);
  } finally {
    await adminPool.end();
  }
}

async function withAppRole<T>(pool: Pool, tenantId: string, role: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE problem_studio_app");
    await client.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.role', $2, true)", [tenantId, role]);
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

describe.runIf(realPostgresUrl)("real Postgres tenant RLS proof", () => {
  let databaseName: string;
  let databaseUrl: string;
  let pool: Pool;

  beforeAll(async () => {
    const migrated = await createMigratedDatabase(realPostgresUrl!);
    databaseName = migrated.databaseName;
    databaseUrl = migrated.databaseUrl;
    pool = new Pool({ connectionString: databaseUrl, max: 2 });

    await pool.query(`
      INSERT INTO tenants (id, name, status, plan, created_at, updated_at)
      VALUES
        ('tenant_a', 'Tenant A', 'active', 'test', now(), now()),
        ('tenant_b', 'Tenant B', 'active', 'test', now(), now())
    `);
    await pool.query(`
      INSERT INTO problems (id, title, domain, target, tenant_id, created_at, updated_at)
      VALUES
        ('problem_a', 'Tenant A problem', 'math', 'target-a', 'tenant_a', now(), now()),
        ('problem_b', 'Tenant B problem', 'math', 'target-b', 'tenant_b', now(), now())
    `);
  }, 30_000);

  afterAll(async () => {
    await pool?.end();
    if (realPostgresUrl && databaseName) {
      await dropDatabase(realPostgresUrl, databaseName);
    }
  });

  afterEach(async () => {
    delete (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__;
    vi.resetModules();
  });

  it("enforces FORCE RLS tenant policies on every tenant-owned table", async () => {
    const { rows } = await pool.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
      policy_count: string;
      uses_app_tenant: boolean;
      uses_ops_admin: boolean;
    }>(
      `
        SELECT
          c.relname,
          c.relrowsecurity,
          c.relforcerowsecurity,
          count(p.polname)::text AS policy_count,
          bool_or(pg_get_expr(p.polqual, p.polrelid) LIKE '%app.tenant_id%') AS uses_app_tenant,
          bool_or(pg_get_expr(p.polqual, p.polrelid) LIKE '%ops_admin%') AS uses_ops_admin
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_policy p ON p.polrelid = c.oid
        WHERE n.nspname = 'public'
          AND c.relname = ANY($1::text[])
        GROUP BY c.relname, c.relrowsecurity, c.relforcerowsecurity
        ORDER BY c.relname
      `,
      [tenantOwnedTables],
    );

    expect(rows.map((row) => row.relname).sort()).toEqual([...tenantOwnedTables].sort());
    for (const row of rows) {
      expect(row.relrowsecurity, `${row.relname} must enable RLS`).toBe(true);
      expect(row.relforcerowsecurity, `${row.relname} must force RLS`).toBe(true);
      expect(Number(row.policy_count), `${row.relname} must have an RLS policy`).toBeGreaterThanOrEqual(1);
      expect(row.uses_app_tenant, `${row.relname} policy must read app.tenant_id`).toBe(true);
      expect(row.uses_ops_admin, `${row.relname} policy must expose explicit ops_admin access`).toBe(true);
    }
  });

  it("blocks cross-tenant reads and writes with the app-layer guard absent", async () => {
    const tenantAView = await withAppRole(pool, "tenant_a", "researcher", async (client) => {
      const visible = await client.query<{ id: string }>("SELECT id FROM problems ORDER BY id");
      const updated = await client.query<{ id: string }>(
        "UPDATE problems SET title = 'leaked' WHERE id = 'problem_b' RETURNING id",
      );
      const deleted = await client.query<{ id: string }>("DELETE FROM problems WHERE id = 'problem_b' RETURNING id");
      return { visible: visible.rows.map((row) => row.id), updated: updated.rows, deleted: deleted.rows };
    });

    expect(tenantAView).toEqual({
      visible: ["problem_a"],
      updated: [],
      deleted: [],
    });

    const adminView = await withAppRole(pool, "tenant_a", "ops_admin", async (client) => {
      const visible = await client.query<{ id: string }>("SELECT id FROM problems ORDER BY id");
      return visible.rows.map((row) => row.id);
    });
    expect(adminView).toEqual(["problem_a", "problem_b"]);
  });

  it("keeps withTenant app.tenant_id scoped to each transaction on a one-connection pool", async () => {
    const oneConnectionPool = new Pool({ connectionString: databaseUrl, max: 1 });
    (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__ = oneConnectionPool;
    vi.resetModules();
    const { currentDb, withTenant } = await import("../../src/generated/db.js");

    const tenantSeen = await Promise.all(
      Array.from({ length: 8 }, (_, index) => {
        const tenantId = index % 2 === 0 ? "tenant_a" : "tenant_b";
        return withTenant(tenantId, "researcher", async () => {
          const result = await currentDb().execute(sql<{ tenant_id: string }>`
            SELECT current_setting('app.tenant_id', true) AS tenant_id
          `);
          return result.rows[0]?.tenant_id;
        });
      }),
    );
    expect(tenantSeen).toEqual(["tenant_a", "tenant_b", "tenant_a", "tenant_b", "tenant_a", "tenant_b", "tenant_a", "tenant_b"]);

    const afterTransactions = await oneConnectionPool.query<{ tenant_id: string | null }>(
      "SELECT nullif(current_setting('app.tenant_id', true), '') AS tenant_id",
    );
    expect(afterTransactions.rows[0]?.tenant_id).toBeNull();
    await oneConnectionPool.end();
  });
});

describe.skipIf(realPostgresUrl)("real Postgres tenant RLS proof", () => {
  it("is skipped unless REAL_POSTGRES_DATABASE_URL is provided", () => {
    expect(realPostgresUrl).toBeUndefined();
  });
});
