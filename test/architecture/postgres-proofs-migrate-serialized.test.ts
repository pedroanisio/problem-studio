// Every real-Postgres proof suite migrates through migrateFreshDatabase.
//
// The suites run in parallel and each migrates its own database, but migration
// 0022 creates a cluster-global role with a check-then-act. Unserialized, they
// race on a fresh cluster and all but one fail. That is exactly the cluster CI
// provides, while a developer's long-lived database hides the race (see
// test/_helpers/migrate-fresh-database.ts). This guard runs in the DEFAULT
// suite, with no database, so a new suite that calls migrate() directly fails
// here instead of failing only in CI.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { maintenanceUrlFor } from "../_helpers/migrate-fresh-database.js";

const INTEGRATION_DIR = join("test", "integration");

function proofSuites(): string[] {
  return readdirSync(INTEGRATION_DIR)
    .filter((entry) => entry.endsWith(".postgres.test.ts"))
    .map((entry) => join(INTEGRATION_DIR, entry))
    .sort();
}

describe("real-Postgres proof suites migrate one at a time per cluster", () => {
  it("finds the proof suites (a guard over zero files proves nothing)", () => {
    expect(proofSuites().length).toBeGreaterThan(0);
  });

  it.each(proofSuites())("%s migrates via migrateFreshDatabase, never migrate() directly", (file) => {
    const source = readFileSync(file, "utf8");
    expect(source, `${file} must call migrateFreshDatabase`).toMatch(/\bmigrateFreshDatabase\(/);
    expect(source, `${file} must not import drizzle's migrator`).not.toMatch(/drizzle-orm\/node-postgres\/migrator/);
  });
});

describe("maintenanceUrlFor", () => {
  it("keeps server and credentials and swaps only the database", () => {
    expect(maintenanceUrlFor("postgres://u:p@db:5432/problem_studio_x1?sslmode=disable")).toBe(
      "postgres://u:p@db:5432/postgres?sslmode=disable",
    );
  });

  it("maps every suite database to the same lock database", () => {
    const a = maintenanceUrlFor("postgres://u:p@db:5432/problem_studio_a");
    const b = maintenanceUrlFor("postgres://u:p@db:5432/problem_studio_b");
    expect(a).toBe(b);
  });
});
