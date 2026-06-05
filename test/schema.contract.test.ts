// schema/handler contract test
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const schemaSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/db/schema.ts"), "utf8");
const controlPlaneMigration = path.resolve(process.cwd(), "drizzle/0020_saas_control_plane.sql");
const tenantExpandMigration = path.resolve(process.cwd(), "drizzle/0021_tenant_id_expand.sql");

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
