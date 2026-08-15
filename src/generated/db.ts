// Drizzle pool wiring (Postgres)
import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const injectedPool = (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__;
const pool = injectedPool ?? new Pool({
  connectionString: process.env.DATABASE_URL || "postgres://postgres:postgres@localhost:5432/postgres",
  max: Number(process.env.PG_MAX || 20),
});
const shouldSetAppRole = !injectedPool && process.env.SPECFORGE_SKIP_APP_ROLE !== "1";

export const db = drizzle(pool);
type Database = typeof db;
const txStore = new AsyncLocalStorage<Database>();

export function currentDb(): Database {
  return txStore.getStore() ?? db;
}

export async function withCurrentTransaction<T>(fn: (tx: Database) => Promise<T>): Promise<T> {
  const active = txStore.getStore();
  if (active) return fn(active);
  return db.transaction(async (tx) => fn(tx as unknown as Database));
}

export async function withTenant<T>(
  tenantId: string,
  role: string | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    if (shouldSetAppRole) {
      await tx.execute(sql.raw("SET LOCAL ROLE problem_studio_app"));
    }
    // ADR-0026 (A3): `app.write_path` joins tenant_id and role as transaction-
    // local session state. A trigger on `claims` stamps it onto every row, so a
    // connection that never set it — psql, a migration, an ETL job, a
    // compromised credential — writes rows stamped 'direct' by construction.
    //
    // This is DIAGNOSIS, not prevention. It does not stop a direct write; it
    // makes one identifiable afterwards, which turns "this row is wrong" into
    // "this row is wrong AND did not come through the API".
    await tx.execute(sql`
      SELECT
        set_config('app.tenant_id', ${tenantId}, true),
        set_config('app.role', ${role ?? ""}, true),
        set_config('app.write_path', 'api', true)
    `);
    return txStore.run(tx as unknown as Database, fn);
  });
}

export { pool };
