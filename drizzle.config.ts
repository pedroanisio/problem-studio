// drizzle-kit configuration
import type { Config } from "drizzle-kit";

export default {
  // Single canonical schema (new_model.sql reconciled in; see its header).
  // Generate migrations from it: `npm run db:generate`.
  schema: "./src/generated/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL || "postgres://postgres:postgres@localhost:5432/postgres",
  },
} satisfies Config;
