// SPECFORGE:GENERATED — RetractClaim command schema test
import { describe, it, expect } from "vitest";
import { RetractClaimCommandSchema } from "../src/generated/types.js";

describe("RetractClaim command schema", () => {
  it("accepts empty input because no fields are required", () => {
    const r = RetractClaimCommandSchema.safeParse({});
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof RetractClaimCommandSchema.safeParse).toBe("function");
  });
});
