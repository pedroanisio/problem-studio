// SPECFORGE:GENERATED — CreateProblem command schema test
import { describe, it, expect } from "vitest";
import { CreateProblemCommandSchema } from "../src/generated/types.js";

describe("CreateProblem command schema", () => {
  it("accepts empty input because no fields are required", () => {
    const r = CreateProblemCommandSchema.safeParse({});
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof CreateProblemCommandSchema.safeParse).toBe("function");
  });
});
