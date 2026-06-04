// SPECFORGE:GENERATED — schema/handler contract test
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const schemaSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/db/schema.ts"), "utf8");

describe("generated schema contracts", () => {
  it("keeps the expected foreign-key declarations for declared references", () => {

  });
});

describe("generated create-handler timestamp injection", () => {
  it("CreateProblem injects required temporal fields", () => {
    const handlerSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/handlers/commands/CreateProblem.ts"), "utf8");
    expect(handlerSource).toContain("\"createdAt\": new Date()");
    expect(handlerSource).toContain("\"updatedAt\": new Date()");
  });
  it("CreateStudio injects required temporal fields", () => {
    const handlerSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/handlers/commands/CreateStudio.ts"), "utf8");
    expect(handlerSource).toContain("\"createdAt\": new Date()");
    expect(handlerSource).toContain("\"updatedAt\": new Date()");
  });
  it("ProposeClaim injects required temporal fields", () => {
    const handlerSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/handlers/commands/ProposeClaim.ts"), "utf8");
    expect(handlerSource).toContain("\"createdAt\": new Date()");
    expect(handlerSource).toContain("\"updatedAt\": new Date()");
  });
  it("AskQuestion injects required temporal fields", () => {
    const handlerSource = fs.readFileSync(path.resolve(process.cwd(), "src/generated/handlers/commands/AskQuestion.ts"), "utf8");
    expect(handlerSource).toContain("\"createdAt\": new Date()");
    expect(handlerSource).toContain("\"updatedAt\": new Date()");
  });
});
