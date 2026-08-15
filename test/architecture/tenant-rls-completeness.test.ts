// Finding #2 of the drift-risk map, closed in the default suite.
//
// The RLS proof said "every tenant-owned table" and meant "every entry in the
// array above" — 54 of 60. `tenant-owned-tables.ts` now derives the set from
// `schema.ts`, so the proof cannot drift from the schema by construction. What
// it CAN still drift from is the migrations: a table can be derived, seeded and
// iterated while no migration ever gave it a policy. These rules close that,
// with no database, on every commit.
//
// The exemption list is checked in both directions, per the `UNDETECTED_LAWS`
// idiom: a table that has since gained FORCE RLS is a stale exemption, and a
// stale exemption masks the next real gap.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  RLS_EXEMPT_TABLES,
  tenantOwnedTables,
  tenantOwnedTablesInSchema,
} from "../_helpers/tenant-owned-tables.js";
import {
  MIN_RATIONALE,
  rlsExemptAccessViolations,
  tenantRlsCompletenessViolations,
  usesTable,
} from "../_helpers/tenant-rls-rules.js";

const SCHEMA = join("src", "generated", "db", "schema.ts");

function migrationSql(): string {
  return readdirSync("drizzle")
    .filter((entry) => entry.endsWith(".sql"))
    .sort()
    .map((entry) => readFileSync(join("drizzle", entry), "utf8"))
    .join("\n");
}

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, acc);
    else if (full.endsWith(".ts")) acc.push(full);
  }
  return acc;
}

function sourceMap(): Record<string, string> {
  return Object.fromEntries(
    sourceFiles("src")
      .filter((file) => file !== SCHEMA)
      .map((file) => [file.replaceAll("\\", "/"), readFileSync(file, "utf8")]),
  );
}

// A minimal sound world, so each broken variant below proves ONE rule.
const SOUND_MIGRATIONS = [
  'ALTER TABLE "claims" ENABLE ROW LEVEL SECURITY;',
  'ALTER TABLE "claims" FORCE ROW LEVEL SECURITY;',
  'CREATE POLICY "claims_tenant_isolation" ON "claims" FOR ALL',
  `  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');`,
].join("\n");
const SOUND_EXEMPTION = {
  users: {
    rationale:
      "ADR-0018 §4: login resolves email → user before any tenant context exists, so a policy reading "
      + "app.tenant_id could never be satisfied on the one query that has to work first.",
    symbol: "users",
    touchedBy: ["src/application/auth/routes.ts"],
  },
};
const SOUND_INPUTS = {
  tenantOwnedInSchema: ["claims", "users"],
  provenTables: ["claims"],
  exempt: SOUND_EXEMPTION,
  migrationSql: SOUND_MIGRATIONS,
};

describe("the tenant-RLS completeness rules bite", () => {
  it("passes a sound world", () => {
    expect(tenantRlsCompletenessViolations(SOUND_INPUTS)).toEqual([]);
  });

  it("flags the exact regression that existed: a tenant-owned table in neither list", () => {
    const violations = tenantRlsCompletenessViolations({
      ...SOUND_INPUTS,
      tenantOwnedInSchema: ["claims", "users", "api_keys"],
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("api_keys declares tenant_id but is neither in the RLS proof");
  });

  it("flags a proven table with no policy in any migration", () => {
    const violations = tenantRlsCompletenessViolations({
      ...SOUND_INPUTS,
      migrationSql: SOUND_MIGRATIONS.split("\n").slice(0, 2).join("\n"),
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("no CREATE POLICY");
  });

  it("flags RLS enabled but not forced — the owner would bypass it", () => {
    const violations = tenantRlsCompletenessViolations({
      ...SOUND_INPUTS,
      migrationSql: SOUND_MIGRATIONS.replace('ALTER TABLE "claims" FORCE ROW LEVEL SECURITY;\n', ""),
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("never FORCEs it");
  });

  it("flags a policy that isolates nothing", () => {
    const violations = tenantRlsCompletenessViolations({
      ...SOUND_INPUTS,
      migrationSql: SOUND_MIGRATIONS.replace("app.tenant_id", "app.nothing"),
    });
    expect(violations.some((v) => v.includes("does not read app.tenant_id"))).toBe(true);
  });

  it("flags a policy with no ops_admin escape", () => {
    const violations = tenantRlsCompletenessViolations({
      ...SOUND_INPUTS,
      migrationSql: SOUND_MIGRATIONS.replace("'ops_admin'", "'researcher'"),
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("no explicit ops_admin escape");
  });

  it("flags a stale exemption — the table gained FORCE RLS", () => {
    const violations = tenantRlsCompletenessViolations({
      ...SOUND_INPUTS,
      migrationSql: `${SOUND_MIGRATIONS}\nALTER TABLE "users" FORCE ROW LEVEL SECURITY;`,
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("the exemption is stale");
  });

  it("flags a stale exemption — the table lost its tenant_id column", () => {
    const violations = tenantRlsCompletenessViolations({ ...SOUND_INPUTS, tenantOwnedInSchema: ["claims"] });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("no longer declares tenant_id");
  });

  it("flags a rationale too thin to be a decision", () => {
    const violations = tenantRlsCompletenessViolations({
      ...SOUND_INPUTS,
      exempt: { users: { ...SOUND_EXEMPTION.users, rationale: "identity table" } },
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("too thin to be a decision");
  });

  it("flags a table claimed by the proof that cannot be tenant-scoped", () => {
    const violations = tenantRlsCompletenessViolations({
      ...SOUND_INPUTS,
      provenTables: ["claims", "webhook_deliveries"],
    });
    expect(violations.some((v) => v.includes("declares no tenant_id column"))).toBe(true);
  });
});

describe("the exempt-table access fence bites", () => {
  const sources = {
    "src/application/auth/routes.ts": "await db.select().from(users).where(eq(users.email, email));",
    "src/application/frame/gates.ts": "// nothing here reads users",
  };

  it("passes when only the declared control-plane modules touch the table", () => {
    expect(rlsExemptAccessViolations(SOUND_EXEMPTION, sources)).toEqual([]);
  });

  it("flags a new module reading an exempt table", () => {
    const violations = rlsExemptAccessViolations(SOUND_EXEMPTION, {
      ...sources,
      "src/application/frame/gates.ts": "const row = await db.select().from(users);",
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("src/application/frame/gates.ts touches users");
  });

  it("flags a listed module that no longer touches the table", () => {
    const violations = rlsExemptAccessViolations(SOUND_EXEMPTION, {
      ...sources,
      "src/application/auth/routes.ts": "// moved to the identity service",
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("no longer touches the table");
  });

  it("counts a query or a column read as use, and a name in prose as mention", () => {
    expect(usesTable("await db.delete(apiKeys).where(x)", "apiKeys")).toBe(true);
    expect(usesTable("eq(apiKeys.tenantId, id)", "apiKeys")).toBe(true);
    expect(usesTable('const skipped = new Set(["api_keys"]); // apiKeys are copied', "apiKeys")).toBe(false);
  });
});

describe("the live schema, proof and migrations agree", () => {
  it("covers every tenant-owned table, or declares why not", () => {
    expect(
      tenantRlsCompletenessViolations({
        tenantOwnedInSchema: tenantOwnedTablesInSchema(),
        provenTables: tenantOwnedTables,
        exempt: RLS_EXEMPT_TABLES,
        migrationSql: migrationSql(),
      }),
    ).toEqual([]);
  });

  it("keeps every exempt table inside its declared control-plane modules", () => {
    expect(rlsExemptAccessViolations(RLS_EXEMPT_TABLES, sourceMap())).toEqual([]);
  });

  it("derives by DB COLUMN name, not by the drizzle property name", () => {
    // The predecessor guard (saas-readiness-architecture.test.ts, removed in
    // ADR-0031) filtered on `"tenantId" in getTableColumns(table)` — the drizzle
    // PROPERTY. Two tenant-owned tables spell it differently and were silently
    // outside every check: `tenant_id: text("tenant_id")` on idempotency_keys,
    // `deletedTenantId: text("tenant_id")` on tenant_deletion_certificates. So
    // did the drift audit's own grep, which is why its list said six, not eight.
    const owned = tenantOwnedTablesInSchema();
    expect(owned).toContain("idempotency_keys");
    expect(owned).toContain("tenant_deletion_certificates");
  });

  it("derives a set worth guarding", () => {
    // A derivation that silently returns nothing would make every check above
    // pass vacuously — the failure mode of guards over discovered sets.
    expect(tenantOwnedTablesInSchema().length).toBeGreaterThanOrEqual(60);
    expect(tenantOwnedTables.length).toBeGreaterThanOrEqual(54);
    expect(Object.keys(RLS_EXEMPT_TABLES).length).toBeGreaterThan(0);
    for (const exemption of Object.values(RLS_EXEMPT_TABLES)) {
      expect(exemption.rationale.length).toBeGreaterThanOrEqual(MIN_RATIONALE);
      expect(exemption.touchedBy.length).toBeGreaterThan(0);
    }
  });
});
