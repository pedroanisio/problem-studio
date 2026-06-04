// SPECFORGE:GENERATED — VerifyClaim command schema test
import { describe, it, expect } from "vitest";
import { VerifyClaimCommandSchema } from "../src/generated/types.js";

describe("VerifyClaim command schema", () => {
  it("accepts empty input because no fields are required", () => {
    const r = VerifyClaimCommandSchema.safeParse({});
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof VerifyClaimCommandSchema.safeParse).toBe("function");
  });
});
