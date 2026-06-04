// SPECFORGE:GENERATED — CreateStudio command schema test
import { describe, it, expect } from "vitest";
import { CreateStudioCommandSchema } from "../src/generated/types.js";

describe("CreateStudio command schema", () => {
  it("accepts empty input because no fields are required", () => {
    const r = CreateStudioCommandSchema.safeParse({});
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof CreateStudioCommandSchema.safeParse).toBe("function");
  });
});
