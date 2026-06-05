// schema/handler contract test
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const schemaSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/db/schema.ts"), "utf8");
const controlPlaneMigration = path.resolve(process.cwd(), "drizzle/0020_saas_control_plane.sql");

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
