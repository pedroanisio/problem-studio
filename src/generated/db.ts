// SPECFORGE:GENERATED — Drizzle pool wiring (Postgres)
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const injectedPool = (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__;
const pool = injectedPool ?? new Pool({
  connectionString: process.env.DATABASE_URL || "postgres://postgres:postgres@localhost:5432/postgres",
  max: Number(process.env.PG_MAX || 20),
});

export const db = drizzle(pool);
export { pool };
