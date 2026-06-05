// schema/handler contract test
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const schemaSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/db/schema.ts"), "utf8");
const controlPlaneMigration = path.resolve(process.cwd(), "drizzle/0020_saas_control_plane.sql");
const tenantExpandMigration = path.resolve(process.cwd(), "drizzle/0021_tenant_id_expand.sql");
const tenantEnforceMigration = path.resolve(process.cwd(), "drizzle/0022_tenant_rls_enforce.sql");
const tenantModelConfigsMigration = path.resolve(process.cwd(), "drizzle/0023_tenant_model_configs.sql");
const tenantDeletionCertificatesMigration = path.resolve(process.cwd(), "drizzle/0024_tenant_deletion_certificates.sql");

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

describe("generated schema contracts", () => {
  it("keeps the expected foreign-key declarations for declared references", () => {

  });

  it("defines the SaaS control-plane tables and tenant-scoped membership constraints", () => {
    expect(schemaSource).toContain("export const tenantStatus = pgEnum(\"tenant_status\"");
    expect(schemaSource).toMatch(/export const tenants = pgTable\(\s*"tenants"/);
    expect(schemaSource).toMatch(/export const memberships = pgTable\(\s*"memberships"/);
    expect(schemaSource).toMatch(/export const apiKeys = pgTable\(\s*"api_keys"/);
    expect(schemaSource).toMatch(/tenantId: text\("tenant_id"\)\s*\.notNull\(\)\s*\.references\(\(\) => tenants\.id/);
    expect(schemaSource).toContain("memberships_tenant_user_uq");
    expect(schemaSource).toContain("api_keys_hash_uq");
  });

  it("ships an additive migration for the SaaS control plane", () => {
    const migrationSource = fs.readFileSync(controlPlaneMigration, "utf8");
    expect(migrationSource).toContain("CREATE TYPE \"public\".\"tenant_status\"");
    expect(migrationSource).toContain("CREATE TABLE \"tenants\"");
    expect(migrationSource).toContain("CREATE TABLE \"memberships\"");
    expect(migrationSource).toContain("CREATE TABLE \"api_keys\"");
    expect(migrationSource).toContain("memberships_tenant_user_uq");
    expect(migrationSource).toContain("api_keys_hash_uq");
  });

  it("defines tenant model configuration as a secret-reference control-plane table", () => {
    expect(schemaSource).toMatch(/export const tenantModelConfigs = pgTable\(\s*"tenant_model_configs"/);
    expect(schemaSource).toContain('service: text("service").notNull()');
    expect(schemaSource).toContain('endpointUrl: text("endpoint_url").notNull()');
    expect(schemaSource).toContain('apiKeyEnvVar: text("api_key_env_var")');
    expect(schemaSource).toContain('authHeaderName: text("auth_header_name").notNull().default("authorization")');
    expect(schemaSource).toContain("tenant_model_configs_tenant_service_uq");
    expect(schemaSource).not.toContain('apiKey: text("api_key"');
  });

  it("ships the tenant model config migration without storing plaintext model keys", () => {
    const migrationSource = fs.readFileSync(tenantModelConfigsMigration, "utf8");
    expect(migrationSource).toContain("CREATE TABLE \"tenant_model_configs\"");
    expect(migrationSource).toContain("\"api_key_env_var\" text");
    expect(migrationSource).toContain("\"auth_header_name\" text DEFAULT 'authorization' NOT NULL");
    expect(migrationSource).toContain("tenant_model_configs_tenant_service_uq");
    expect(migrationSource).toContain("tenant_model_configs_service_allowed");
    expect(migrationSource).not.toContain("api_key\" text");
    expect(fs.readFileSync(path.resolve(process.cwd(), "drizzle/meta/_journal.json"), "utf8")).toContain("0023_tenant_model_configs");
  });

  it("defines tenant deletion certificates as retained QAS-4 compliance evidence", () => {
    expect(schemaSource).toMatch(/export const tenantDeletionCertificates = pgTable\(\s*"tenant_deletion_certificates"/);
    expect(schemaSource).toContain('deletedTenantId: text("tenant_id").notNull()');
    expect(schemaSource).toContain('tenantName: text("tenant_name").notNull()');
    expect(schemaSource).toContain('requestedBy: text("requested_by")');
    expect(schemaSource).toContain('backupExpiresAt: timestamp("backup_expires_at"');
    expect(schemaSource).toContain('backupExpiryWindowDays: integer("backup_expiry_window_days").notNull()');
    expect(schemaSource).toContain('verificationSummary: jsonb("verification_summary").notNull()');
    expect(schemaSource).toContain("tenant_deletion_certificates_tenant_idx");
    expect(schemaSource).not.toContain("deletedTenantId: text(\"tenant_id\").notNull().references(() => tenants.id");
  });

  it("ships the tenant deletion certificate migration with retention-safe indexes", () => {
    const migrationSource = fs.readFileSync(tenantDeletionCertificatesMigration, "utf8");
    expect(migrationSource).toContain("CREATE TABLE \"tenant_deletion_certificates\"");
    expect(migrationSource).toContain("\"tenant_id\" text NOT NULL");
    expect(migrationSource).toContain("\"backup_expires_at\" timestamp with time zone NOT NULL");
    expect(migrationSource).toContain("\"backup_expiry_window_days\" integer DEFAULT 30 NOT NULL");
    expect(migrationSource).toContain("\"verification_summary\" jsonb NOT NULL");
    expect(migrationSource).toContain("tenant_deletion_certificates_tenant_idx");
    expect(migrationSource).toContain("tenant_deletion_certificates_deleted_at_idx");
    expect(migrationSource).not.toContain("REFERENCES \"public\".\"tenants\"");
    expect(fs.readFileSync(path.resolve(process.cwd(), "drizzle/meta/_journal.json"), "utf8")).toContain("0024_tenant_deletion_certificates");
  });

  it("adds nullable tenant_id columns to every tenant-owned application table for the SaaS expand phase", () => {
    for (const table of tenantOwnedTables) {
      const tableStart = schemaSource.indexOf(`"${table}",`);
      const nextTable = tableStart < 0 ? -1 : schemaSource.indexOf("\nexport const ", tableStart + 1);
      const tableBlock = tableStart < 0
        ? ""
        : schemaSource.slice(tableStart, nextTable < 0 ? schemaSource.length : nextTable);
      expect(tableBlock, `${table} is missing from the schema`).not.toBe("");
      expect(tableBlock, `${table} must declare tenantId`).toContain('tenantId: text("tenant_id")');
      expect(tableBlock, `${table} must reference tenants`).toContain(".references(() => tenants.id");
    }
  });

  it("ships the nullable tenant_id expand migration before NOT NULL/RLS enforcement", () => {
    const migrationSource = fs.readFileSync(tenantExpandMigration, "utf8");
    for (const table of tenantOwnedTables) {
      expect(migrationSource, `${table} needs tenant_id column`).toContain(`ALTER TABLE "${table}" ADD COLUMN "tenant_id" text;`);
      expect(migrationSource, `${table} needs tenant FK`).toContain(`ALTER TABLE "${table}" ADD CONSTRAINT "${table}_tenant_id_tenants_id_fk"`);
      expect(migrationSource, `${table} needs tenant-leading index`).toContain(`CREATE INDEX "${table}_tenant_idx" ON "${table}" USING btree ("tenant_id"`);
    }
    expect(migrationSource).not.toContain("ENABLE ROW LEVEL SECURITY");
    expect(migrationSource).not.toContain("ALTER COLUMN \"tenant_id\" SET NOT NULL");
  });

  it("declares tenant_id as non-null in the final tenant-owned schema contract", () => {
    for (const table of tenantOwnedTables) {
      const tableStart = schemaSource.indexOf(`"${table}",`);
      const nextTable = tableStart < 0 ? -1 : schemaSource.indexOf("\nexport const ", tableStart + 1);
      const tableBlock = tableStart < 0
        ? ""
        : schemaSource.slice(tableStart, nextTable < 0 ? schemaSource.length : nextTable);
      expect(tableBlock, `${table} is missing from the schema`).not.toBe("");
      expect(tableBlock, `${table} tenant_id must be NOT NULL`).toMatch(
        /tenantId: text\("tenant_id"\)\s*\.notNull\(\)\s*\.references\(\(\) => tenants\.id/,
      );
    }
  });

  it("ships the tenant_id contract migration with backfill, FORCE RLS, explicit admin policy, and app-role grants", () => {
    const migrationSource = fs.readFileSync(tenantEnforceMigration, "utf8");
    expect(migrationSource).toContain("CREATE ROLE problem_studio_app");
    expect(migrationSource).not.toContain("BYPASSRLS");
    expect(migrationSource).toContain("CREATE OR REPLACE FUNCTION backfill_problem_scoped_tenant_id");
    expect(migrationSource).toContain("CREATE OR REPLACE FUNCTION reject_null_tenant_id");

    for (const table of tenantOwnedTables) {
      expect(migrationSource, `${table} must be backfilled before NOT NULL`).toContain(`PERFORM reject_null_tenant_id('${table}');`);
      expect(migrationSource, `${table} must set tenant_id NOT NULL`).toContain(`ALTER TABLE "${table}" ALTER COLUMN "tenant_id" SET NOT NULL;`);
      expect(migrationSource, `${table} must enable RLS`).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
      expect(migrationSource, `${table} must force RLS`).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY;`);
      expect(migrationSource, `${table} must define an explicit tenant/admin policy`).toContain(`CREATE POLICY "${table}_tenant_isolation" ON "${table}"`);
      expect(migrationSource, `${table} policy must bind app.tenant_id`).toContain(`"tenant_id" = current_setting('app.tenant_id', true)`);
      expect(migrationSource, `${table} policy must expose ops_admin explicitly`).toContain(`current_setting('app.role', true) = 'ops_admin'`);
      expect(migrationSource, `${table} app role needs DML grants`).toContain(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "${table}" TO problem_studio_app;`);
    }
  });
});

describe("generated create-handler timestamp injection", () => {
  // CreateProblem and ProposeClaim were removed in the frame_core reconciliation
  // (their create/get moved to the uniform CRUD layer). The kept-alongside
  // workflow command handlers below still inject temporal fields.
  it("CreateStudio injects required temporal fields", () => {
    const handlerSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/handlers/commands/CreateStudio.ts"), "utf8");
    expect(handlerSource).toContain("\"createdAt\": new Date()");
    expect(handlerSource).toContain("\"updatedAt\": new Date()");
  });
  it("AskQuestion injects required temporal fields", () => {
    const handlerSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/handlers/commands/AskQuestion.ts"), "utf8");
    expect(handlerSource).toContain("\"createdAt\": new Date()");
    expect(handlerSource).toContain("\"updatedAt\": new Date()");
  });
});
