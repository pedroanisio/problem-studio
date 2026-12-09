// Migrate a freshly created per-suite database, one suite at a time per cluster.
//
// ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
//
// Every real-Postgres proof suite creates its own database and migrates it, on
// the theory that a private database isolates the suite. It does not isolate
// everything: ROLES ARE CLUSTER-GLOBAL. Migration 0022 creates
// `problem_studio_app` with a check-then-act
//
//   IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'problem_studio_app')
//   THEN CREATE ROLE problem_studio_app NOLOGIN;
//
// which is correct for one migrator and a race for several. Vitest runs the
// suite files in parallel, so on a FRESH cluster (CI's Postgres service is
// always fresh) all of them see "no role", all of them create it, one commits,
// and the rest fail with `duplicate key value violates unique constraint
// "pg_authid_rolname_index"`. On a long-lived developer database the role
// already exists, the race never opens, and the suites pass. That is how they
// could be reported green locally while the CI step could not pass.
//
// The concurrency is introduced here, by the harness, so it is closed here.
// Rewriting 0022 would edit a migration every deployed database has already
// recorded as applied, and production applies it once.
//
// The lock is a session-level advisory lock taken in the `postgres` maintenance
// database. Advisory locks are scoped to the database they are taken in, so
// every suite must take it in the SAME database, whichever one it migrates.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

/** Shared by every suite; any fixed bigint works, it only has to agree. */
export const MIGRATION_LOCK_KEY = 0x7073_6d69; // "psmi"

/** The same server and credentials as `databaseUrl`, pointed at the `postgres` maintenance database. */
export function maintenanceUrlFor(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  url.pathname = "/postgres";
  return url.toString();
}

/**
 * Apply ./drizzle to `databaseUrl` while holding the cluster-wide migration
 * lock, so no two suites run migrations against one cluster at the same time.
 * Throws whatever the migration throws; the lock is released either way.
 */
export async function migrateFreshDatabase(databaseUrl: string): Promise<void> {
  const lockPool = new Pool({ connectionString: maintenanceUrlFor(databaseUrl), max: 1 });
  const lock = await lockPool.connect();
  try {
    await lock.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
    const migrationPool = new Pool({ connectionString: databaseUrl, max: 1 });
    try {
      await migrate(drizzle(migrationPool), { migrationsFolder: "./drizzle" });
    } finally {
      await migrationPool.end();
    }
  } finally {
    // Session-level lock: ending the connection would release it too, but an
    // explicit unlock keeps the hold time to exactly the migration.
    await lock.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]).catch(() => undefined);
    lock.release();
    await lockPool.end();
  }
}
