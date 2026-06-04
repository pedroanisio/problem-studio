// SPECFORGE:GENERATED — SupersedeClaim command schema test
import { describe, it, expect } from "vitest";
import { SupersedeClaimCommandSchema } from "../src/generated/types.js";

describe("SupersedeClaim command schema", () => {
  it("accepts empty input because no fields are required", () => {
    const r = SupersedeClaimCommandSchema.safeParse({});
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof SupersedeClaimCommandSchema.safeParse).toBe("function");
  });
});
