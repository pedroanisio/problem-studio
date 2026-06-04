// SPECFORGE:GENERATED — ContestClaim command schema test
import { describe, it, expect } from "vitest";
import { ContestClaimCommandSchema } from "../src/generated/types.js";

describe("ContestClaim command schema", () => {
  it("accepts empty input because no fields are required", () => {
    const r = ContestClaimCommandSchema.safeParse({});
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof ContestClaimCommandSchema.safeParse).toBe("function");
  });
});
