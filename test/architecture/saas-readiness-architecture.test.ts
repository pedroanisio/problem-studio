import { existsSync, readFileSync, readdirSync } from "node:fs";
import { getTableColumns, getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import * as schema from "../../src/generated/db/schema.js";

const SAAS_1_DB_MODULES = [
  "src/application/crud/factory.ts",
  "src/application/reasoning/routes.ts",
  "src/application/rdf/export.ts",
  "src/application/evaluation/generativeness.ts",
  "src/application/evaluation/metrics.ts",
  "src/application/evaluation/brief.ts",
  "src/application/import/routes.ts",
  "src/application/papers/persist.ts",
  "src/application/dedup-review.ts",
  "src/application/frame/dossier.ts",
  "src/application/frontier.ts",
] as const;

const TENANT_BOUND_REQUEST_MODULES = [
  "src/application/crud/factory.ts",
  "src/application/dedup-review.ts",
  "src/application/evaluation/brief.ts",
  "src/application/evaluation/generativeness.ts",
  "src/application/evaluation/metrics.ts",
  "src/application/frame/dossier.ts",
  "src/application/frontier.ts",
  "src/application/import/routes.ts",
  "src/application/papers/routes.ts",
  "src/application/rdf/export.ts",
  "src/application/rdf/shacl.ts",
  "src/application/rdf/triplestore-routes.ts",
  "src/application/reasoning/routes.ts",
  "src/generated/handlers/commands/AskQuestion.ts",
  "src/generated/handlers/commands/CommitSession.ts",
  "src/generated/handlers/commands/CreateSource.ts",
  "src/generated/handlers/commands/CreateStudio.ts",
  "src/generated/handlers/commands/ResolveQuestion.ts",
  "src/generated/handlers/queries/GetSource.ts",
  "src/generated/handlers/queries/ListClaimsForProblem.ts",
  "src/generated/handlers/queries/ListFactsForProblem.ts",
  "src/generated/handlers/queries/ListSourcesForProblem.ts",
  "src/generated/handlers/queries/ListStudiosForProblem.ts",
] as const;

function tenantOwnedTablesFromPostgresProof(): string[] {
  const source = readFileSync("test/integration/tenant-rls.postgres.test.ts", "utf8");
  const match = source.match(/const tenantOwnedTables = \[([\s\S]*?)\] as const;/);
  if (!match) throw new Error("tenantOwnedTables list not found in real Postgres proof");
  return [...match[1].matchAll(/"([^"]+)"/g)].map((table) => table[1]);
}

function tenantOwnedTablesFromSchema(): string[] {
  const controlAndInfraTables = new Set([
    "memberships",
    "api_keys",
    "tenant_model_configs",
    "tenant_recovery_policies",
    "events_outbox",
    // Identity rows are GLOBAL by design (ADR-0018): login resolves an email
    // to a user BEFORE any tenant context exists, so RLS-by-tenant on users
    // would deny the very lookup that establishes the tenant. tenantId here
    // names the personal tenant (FK cascade covers offboarding).
    "users",
  ]);
  const tables: string[] = [];
  for (const value of Object.values(schema as Record<string, unknown>)) {
    if (!is(value, PgTable)) continue;
    const tableName = getTableName(value);
    if (controlAndInfraTables.has(tableName)) continue;
    const columns = getTableColumns(value);
    if ("tenantId" in columns) tables.push(tableName);
  }
  return tables.sort();
}

const PROBLEM_SCOPED_TENANT_STAMPS = [
  ["claims", "problem_id"],
  ["facts", "problem_id"],
  ["evidence", "problem_id"],
  ["citations", "problem_id"],
  ["quotations", "problem_id"],
  ["findings", "problem_id"],
  ["limitations", "problem_id"],
  ["claim_relationships", "problem_id"],
  ["clauses", "problem_id"],
  ["constructions", "problem_id"],
  ["obstructions", "problem_id"],
  ["reductions", "problem_id"],
  ["formal_models", "problem_id"],
  ["watch_conditions", "problem_id"],
  ["observations", "problem_id"],
  ["claim_corrections", "problem_id"],
  ["frame_sessions", "problem_id"],
  ["proposed_trials", "problem_id"],
  ["status_corrections", "problem_id"],
  ["directions", "problem_id"],
  ["resumptions", "problem_id"],
  ["attack_plans", "problem_id"],
  ["review_patches", "problem_id"],
  ["tooling_updates", "problem_id"],
  ["archived_records", "problem_id"],
  ["trials", "problem_id"],
  ["gate_records", "problem_id"],
  ["structural_scans", "problem_id"],
  ["entity_equivalences", "problem_id"],
  ["property_equivalences", "problem_id"],
  ["ontology_axioms", "problem_id"],
  ["canonical_triple_candidates", "problem_id"],
  ["reasoning_inferences", "problem_id"],
  ["studios", "problemId"],
  ["questions", "problemId"],
  ["sources", "problemId"],
  ["problem_fragments", "problemId"],
] as const;

const PARENT_SCOPED_TENANT_STAMPS = [
  ["sessions", "studios", "studioId"],
  ["verifications", "claims", "claim_id"],
  ["disputes", "claims", "claim_id_1"],
  ["claim_resolutions", "claims", "claim_id"],
  ["claim_audit_log", "claims", "claim_id"],
  ["fact_relationships", "facts", "fact_id_1"],
  ["clause_status_updates", "clauses", "clause_id"],
] as const;

describe("SaaS readiness architecture", () => {
  it("routes SAAS-1 application database work through currentDb()", () => {
    const directDbImports = SAAS_1_DB_MODULES.filter((file) => {
      const source = readFileSync(file, "utf8");
      return /import\s*\{\s*db\s*\}\s*from\s*["'].*generated\/db\.js["'];/.test(source);
    });

    expect(directDbImports).toEqual([]);
  });

  it("binds tenant-attached request database work through withRequestTenant()", () => {
    const unbound = TENANT_BOUND_REQUEST_MODULES.filter((file) => {
      const source = readFileSync(file, "utf8");
      const attachCount = source.match(/attachTenant\(req\);/g)?.length ?? 0;
      const wrapperCount = source.match(/withRequestTenant\(req/g)?.length ?? 0;
      return attachCount > wrapperCount;
    });

    expect(unbound).toEqual([]);
  });

  it("mounts a first-party tenant lifecycle control plane", () => {
    const buildApp = readFileSync("src/generated/buildApp.ts", "utf8");
    const openapi = readFileSync("src/generated/openapi.ts", "utf8");

    expect(buildApp).toContain("registerTenantAdminRoutes");
    expect(openapi).toContain("/admin/tenants");
    expect(openapi).toContain("/admin/tenants/{id}/suspend");
    expect(openapi).toContain("/admin/tenants/{id}/offboard");
  });

  it("resolves request roles from tenant memberships, not only JWT claims", () => {
    const tenantMiddleware = readFileSync("src/generated/middleware/tenant.ts", "utf8");

    expect(tenantMiddleware).toContain("memberships");
    expect(tenantMiddleware).toContain("tenant membership is required");
    expect(tenantMiddleware).toContain("setRequestRole(req, membership.role)");
  });

  it("makes the api_keys control-plane table an enforceable auth scheme", () => {
    const authMiddleware = readFileSync("src/generated/middleware/auth.ts", "utf8");
    const crudFactory = readFileSync("src/application/crud/factory.ts", "utf8");
    const crudRegister = readFileSync("src/application/crud/register.ts", "utf8");
    const openapi = readFileSync("src/generated/openapi.ts", "utf8");

    expect(authMiddleware).toContain("apiKeys");
    expect(authMiddleware).toContain("x-api-key");
    expect(authMiddleware).toContain("apiKeyId");
    expect(crudFactory).toContain("APPLICATION_AUTH_SCHEMES");
    expect(crudRegister).toContain("APPLICATION_AUTH_SCHEMES");
    expect(openapi).toContain("apiKeyAuth");
  });

  it("labels request metrics by tenant for SaaS operations visibility", () => {
    const observability = readFileSync("src/generated/middleware/observability.ts", "utf8");

    expect(observability).toContain("tenant_id");
    expect(observability).toContain("tenantIdFromRequest");
    expect(observability).toContain('?? "none"');
  });

  it("keeps Agent PII classification wired into redaction and OpenAPI contracts", () => {
    const registry = readFileSync("src/generated/piiRegistry.ts", "utf8");
    const observability = readFileSync("src/generated/middleware/observability.ts", "utf8");
    const crudRegister = readFileSync("src/application/crud/register.ts", "utf8");
    const crudFactory = readFileSync("src/application/crud/factory.ts", "utf8");
    const encryption = readFileSync("src/application/compliance/piiEncryption.ts", "utf8");

    for (const field of ["email", "organization", "credentials", "notes"]) {
      expect(registry).toContain(`"${field}"`);
    }
    expect(registry).toContain("Agent");
    expect(observability).toContain("LOGGER_REDACT_PATHS");
    expect(observability).toContain("loggerRedactPaths(PII_FIELD_NAMES)");
    expect(crudRegister).toContain('"x-pii"');
    expect(crudRegister).toContain("PII_FIELDS_BY_ENTITY");
    expect(encryption).toContain("PII_ENCRYPTION_KEY_BASE64");
    expect(encryption).toContain("aes-256-gcm");
    expect(crudFactory).toContain("encryptEntityPiiForStorage");
    expect(crudFactory).toContain("decryptEntityPiiForResponse");
  });

  it("records tenant usage events and enforces tenant quota keys", () => {
    const crudFactory = readFileSync("src/application/crud/factory.ts", "utf8");
    const rateLimit = readFileSync("src/generated/middleware/rateLimit.ts", "utf8");

    expect(crudFactory).toContain("ApiCallUsageRecorded");
    expect(crudFactory).toContain("recordApiCallUsage");
    expect(rateLimit).toContain("tenant:");
    expect(rateLimit).toContain("tenantRateLimitRps");
  });

  it("exposes a first-party tenant usage reporting surface", () => {
    const tenancyRoutes = readFileSync("src/application/tenancy/routes.ts", "utf8");
    const openapi = readFileSync("src/generated/openapi.ts", "utf8");

    expect(tenancyRoutes).toContain("tenantUsage");
    expect(tenancyRoutes).toContain("ApiCallUsageRecorded");
    expect(openapi).toContain("/admin/tenants/{id}/usage");
    expect(openapi).toContain("GetTenantUsage");
  });

  it("disables raw tenant SPARQL and uses tenant-scoped RDF graph IRIs", () => {
    const routes = readFileSync("src/application/rdf/triplestore-routes.ts", "utf8");
    const triplestore = readFileSync("src/infrastructure/triplestore.ts", "utf8");

    expect(routes).toContain("Raw SPARQL is disabled");
    expect(routes).toContain("/problems/:problemId/rdf/query");
    expect(routes).not.toMatch(/sparqlQuery\(parsed\.data\.query\)/);
    expect(triplestore).toContain("/tenant/${encodeURIComponent(tenantId)}/problem/");
    expect(triplestore).toContain("problemClaimsQuery");
  });

  it("meters external reasoning usage and enforces a tenant spend ceiling", () => {
    const routes = readFileSync("src/application/reasoning/routes.ts", "utf8");
    const config = readFileSync("src/generated/config.ts", "utf8");
    const tenancyRoutes = readFileSync("src/application/tenancy/routes.ts", "utf8");

    expect(routes).toContain("ReasoningExternalUsageRecorded");
    expect(routes).toContain("enforceExternalReasoningSpendLimit");
    expect(config).toContain("TENANT_EXTERNAL_REASONING_MONTHLY_SPEND_LIMIT_CENTS");
    expect(tenancyRoutes).toContain("externalReasoningCostCents");
  });

  it("routes external reasoning through per-tenant model config instead of only global env hooks", () => {
    const schema = readFileSync("src/generated/db/schema.ts", "utf8");
    const tenancyRoutes = readFileSync("src/application/tenancy/routes.ts", "utf8");
    const reasoningRoutes = readFileSync("src/application/reasoning/routes.ts", "utf8");

    expect(schema).toContain("tenantModelConfigs");
    expect(schema).toContain("apiKeyEnvVar");
    expect(tenancyRoutes).toContain("/admin/tenants/:id/model-configs/:service");
    expect(reasoningRoutes).toContain("resolveExternalReasoningConfig");
    expect(reasoningRoutes).toContain("tenantModelConfigs");
    expect(reasoningRoutes).toContain("process.env[config.apiKeyEnvVar]");
  });

  it("emits retained deletion certificates with backup expiry evidence for QAS-4 offboarding", () => {
    const schema = readFileSync("src/generated/db/schema.ts", "utf8");
    const tenancyRoutes = readFileSync("src/application/tenancy/routes.ts", "utf8");
    const triplestore = readFileSync("src/infrastructure/triplestore.ts", "utf8");
    const openapi = readFileSync("src/generated/openapi.ts", "utf8");

    expect(schema).toContain("tenantDeletionCertificates");
    expect(schema).toContain("backupExpiresAt");
    expect(schema).toContain("verificationSummary");
    expect(triplestore).toContain("deleteProblemGraph");
    expect(triplestore).toContain("deleteProblemGraphs");
    expect(tenancyRoutes).toContain("createDeletionCertificate");
    expect(tenancyRoutes).toContain("tenantProblemIds");
    expect(tenancyRoutes).toContain("deleteProblemGraphs");
    expect(tenancyRoutes).toContain("backupExpiryWindowDays");
    expect(tenancyRoutes).toContain("sqlResidualRows");
    expect(tenancyRoutes).toContain("graphDeletion");
    expect(openapi).toContain("deletionCertificate");
    expect(openapi).toContain("backupExpiresAt");
    expect(openapi).toContain("graphDeletion");
    expect(openapi).toContain("problemGraphCount");
  });

  it("makes Backup/DR targets a concrete ops contract instead of an unspecified gap", () => {
    const config = readFileSync("src/generated/config.ts", "utf8");
    const tenancyRoutes = readFileSync("src/application/tenancy/routes.ts", "utf8");
    const openapi = readFileSync("src/generated/openapi.ts", "utf8");
    const docs = readFileSync("docs/saas-readiness-architecture.md", "utf8");

    for (const envName of [
      "TENANT_BACKUP_EXPIRY_WINDOW_DAYS",
      "TENANT_BACKUP_RPO_MINUTES",
      "TENANT_BACKUP_RTO_MINUTES",
      "TENANT_RESTORE_DRILL_INTERVAL_DAYS",
    ]) {
      expect(config).toContain(envName);
    }
    expect(tenancyRoutes).toContain("tenantRecoveryPolicy");
    expect(tenancyRoutes).toContain("/admin/tenants/:id/recovery-policy");
    expect(openapi).toContain("/admin/tenants/{id}/recovery-policy");
    expect(openapi).toContain("GetTenantRecoveryPolicy");
    expect(docs).toContain("recovery-policy");
    expect(docs).not.toContain("| **Backup / DR** | unspecified |");
  });

  it("makes db:generate idempotency and Drizzle snapshot hygiene a checked release gate", () => {
    const packageJson = readFileSync("package.json", "utf8");
    const docs = readFileSync("docs/saas-readiness-architecture.md", "utf8");
    const checkerPath = "scripts/check-db-generate-idempotent.mjs";
    const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as {
      entries: Array<{ idx: number }>;
    };

    expect(packageJson).toContain('"check:db-generate"');
    expect(existsSync(checkerPath)).toBe(true);
    expect(readFileSync(checkerPath, "utf8")).toContain("drizzle-kit generate");
    expect(docs).toContain("check:db-generate");

    const latest = journal.entries.at(-1);
    expect(latest).toBeDefined();
    expect(existsSync(`drizzle/meta/${String(latest!.idx).padStart(4, "0")}_snapshot.json`)).toBe(true);

    const journalIndexes = new Set(journal.entries.map((entry) => entry.idx));
    const snapshotFiles = readdirSync("drizzle/meta")
      .filter((file) => /^\d{4}_snapshot\.json$/.test(file))
      .sort()
      .map((file) => `drizzle/meta/${file}`);

    expect(snapshotFiles.length).toBeGreaterThan(0);
    for (const snapshotPath of snapshotFiles) {
      expect(journalIndexes.has(Number(snapshotPath.slice("drizzle/meta/".length, "drizzle/meta/0000".length)))).toBe(true);
    }

    let previousId = "00000000-0000-0000-0000-000000000000";
    const ids = new Set<string>();
    for (const snapshotPath of snapshotFiles) {
      const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as { id: string; prevId: string };
      expect(ids.has(snapshot.id), `${snapshotPath} must have a unique snapshot id`).toBe(false);
      expect(snapshot.prevId, `${snapshotPath} must point to the previous committed snapshot id`).toBe(previousId);
      ids.add(snapshot.id);
      previousId = snapshot.id;
    }
  });

  it("keeps QAS-1 tenant isolation proof on a real Postgres gate", () => {
    const packageJson = readFileSync("package.json", "utf8");
    const testSource = readFileSync("test/integration/tenant-rls.postgres.test.ts", "utf8");
    const dbSource = readFileSync("src/generated/db.ts", "utf8");

    expect(packageJson).toContain("test:postgres-rls");
    expect(packageJson).toContain("REAL_POSTGRES_DATABASE_URL");
    expect(testSource).toContain("relforcerowsecurity");
    expect(testSource).toContain("SET LOCAL ROLE problem_studio_app");
    expect(testSource).toContain("withTenant");
    expect(testSource).toContain("app.tenant_id");
    expect(testSource).toContain("seedTenantOwnedRows");
    expect(testSource).toContain("tableIsolationCases");
    expect(testSource).toContain("for (const tableCase of tableIsolationCases)");
    expect(testSource).toContain("SELECT id FROM");
    expect(testSource).toContain("UPDATE");
    expect(testSource).toContain("DELETE FROM");
    expect(dbSource).toContain("SET LOCAL ROLE problem_studio_app");
    expect(dbSource).toContain("SPECFORGE_SKIP_APP_ROLE");
  });

  it("keeps the RLS migration contract aligned with the real Postgres tenant-owned table list", () => {
    const tenantIdExpandMigration = readFileSync("drizzle/0021_tenant_id_expand.sql", "utf8");
    const migration = readFileSync("drizzle/0022_tenant_rls_enforce.sql", "utf8");
    // Tenant-owned tables added AFTER 0022 (e.g. breakthrough_classifications)
    // carry their own RLS/policy/grant/index in their introducing migration and
    // are created tenant_id NOT NULL inline (no backfill). The contract is checked
    // across the whole migration set, but the original 0022 cohort keeps the
    // strict in-0022 backfill + NOT-NULL + 0021-index requirements.
    const allMigrations = readdirSync("drizzle")
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => readFileSync(`drizzle/${f}`, "utf8"))
      .join("\n");
    const tenantOwnedTables = tenantOwnedTablesFromPostgresProof();

    expect(tenantOwnedTables.length).toBeGreaterThan(40);
    expect(migration).toContain("CREATE ROLE problem_studio_app NOLOGIN");
    expect(migration).toContain("GRANT USAGE ON SCHEMA public TO problem_studio_app");
    expect(migration).not.toMatch(/\bBYPASSRLS\b/i);

    for (const table of tenantOwnedTables) {
      const inOriginalCohort = migration.includes(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      // The full RLS contract must hold somewhere in the migration set.
      expect(allMigrations, `${table} must enable row-level security`).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      expect(allMigrations, `${table} must force row-level security`).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      expect(allMigrations, `${table} must install a tenant isolation policy`).toContain(`CREATE POLICY "${table}_tenant_isolation" ON "${table}"`);
      expect(allMigrations, `${table} policy must bind app.tenant_id`).toContain(`"tenant_id" = current_setting('app.tenant_id', true)`);
      expect(allMigrations, `${table} policy must preserve explicit ops_admin access`).toContain(
        `current_setting('app.role', true) = 'ops_admin'`,
      );
      expect(allMigrations, `${table} must grant app role DML access through RLS`).toContain(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "${table}" TO problem_studio_app`,
      );
      expect(allMigrations, `${table} must have a tenant-leading index for RLS predicate performance`).toContain(
        `CREATE INDEX "${table}_tenant_idx" ON "${table}" USING btree ("tenant_id")`,
      );
      if (inOriginalCohort) {
        // The 0022 cohort pre-existed RLS enforcement, so it had to backfill +
        // tighten tenant_id and shipped its index in 0021.
        expect(migration, `${table} must reject null tenant backfill before NOT NULL`).toContain(`reject_null_tenant_id('${table}')`);
        expect(migration, `${table} must make tenant_id required`).toContain(`ALTER TABLE "${table}" ALTER COLUMN "tenant_id" SET NOT NULL`);
        expect(tenantIdExpandMigration, `${table} must have a tenant-leading index for RLS predicate performance`).toContain(
          `CREATE INDEX "${table}_tenant_idx" ON "${table}" USING btree ("tenant_id")`,
        );
      }
    }
  });

  it("derives the tenant-owned RLS proof table list from schema tenantId columns", () => {
    expect(tenantOwnedTablesFromPostgresProof().sort()).toEqual(tenantOwnedTablesFromSchema());
  });

  it("installs DB trigger backstops for Appendix A.2 tenant stamp invariants", () => {
    const migration = readFileSync("drizzle/0022_tenant_rls_enforce.sql", "utf8");

    expect(migration).toContain("CREATE OR REPLACE FUNCTION stamp_problem_scoped_tenant_id()");
    expect(migration).toContain("CREATE OR REPLACE FUNCTION stamp_parent_scoped_tenant_id()");
    expect(migration).toContain("CREATE OR REPLACE FUNCTION stamp_deduplication_result_tenant_id()");

    for (const [table, column] of PROBLEM_SCOPED_TENANT_STAMPS) {
      expect(migration, `${table} must install a problem-scoped tenant stamp trigger`).toContain(
        `CREATE TRIGGER "${table}_stamp_tenant_id"`,
      );
      expect(migration, `${table} trigger must fire when parent or tenant changes`).toContain(
        `BEFORE INSERT OR UPDATE OF "${column}", "tenant_id" ON "${table}"`,
      );
      expect(migration, `${table} trigger must stamp from its problems parent`).toContain(
        `EXECUTE FUNCTION stamp_problem_scoped_tenant_id('${column}')`,
      );
    }

    for (const [table, parent, column] of PARENT_SCOPED_TENANT_STAMPS) {
      expect(migration, `${table} must install a parent-scoped tenant stamp trigger`).toContain(
        `CREATE TRIGGER "${table}_stamp_tenant_id"`,
      );
      expect(migration, `${table} trigger must fire when parent or tenant changes`).toContain(
        `BEFORE INSERT OR UPDATE OF "${column}", "tenant_id" ON "${table}"`,
      );
      expect(migration, `${table} trigger must stamp from its already-stamped parent`).toContain(
        `EXECUTE FUNCTION stamp_parent_scoped_tenant_id('${parent}', '${column}')`,
      );
    }

    expect(migration).toContain('CREATE TRIGGER "deduplication_results_stamp_tenant_id"');
    expect(migration).toContain(
      'BEFORE INSERT OR UPDATE OF "source_table", "source_id", "tenant_id" ON "deduplication_results"',
    );
    expect(migration).toContain("EXECUTE FUNCTION stamp_deduplication_result_tenant_id()");

    for (const directTenantTable of ["problems", "agents", "works"]) {
      expect(migration, `${directTenantTable} is directly tenant-owned and should not derive tenant_id`).not.toContain(
        `CREATE TRIGGER "${directTenantTable}_stamp_tenant_id"`,
      );
    }
  });
});
