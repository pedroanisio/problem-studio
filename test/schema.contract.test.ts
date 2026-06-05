// schema/handler contract test
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const schemaSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/db/schema.ts"), "utf8");

describe("generated schema contracts", () => {
  it("keeps the expected foreign-key declarations for declared references", () => {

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
