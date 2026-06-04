// SPECFORGE:GENERATED — CreateProblem command schema test
// Updated: the create command now carries the Problem entity's client-supplied
// fields (title/domain/target) instead of an empty body, so empty input is
// correctly rejected and a complete payload is accepted.
import { describe, it, expect } from "vitest";
import { CreateProblemCommandSchema } from "../src/generated/types.js";

describe("CreateProblem command schema", () => {
  it("rejects empty input because required fields are missing", () => {
    const r = CreateProblemCommandSchema.safeParse({});
    expect(r.success).toBe(false);
  });
  it("accepts a complete payload", () => {
    const r = CreateProblemCommandSchema.safeParse({ title: "T", domain: "D", target: "X" });
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof CreateProblemCommandSchema.safeParse).toBe("function");
  });
});
