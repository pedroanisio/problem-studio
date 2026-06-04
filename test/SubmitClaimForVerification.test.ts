// SPECFORGE:GENERATED — SubmitClaimForVerification command schema test
import { describe, it, expect } from "vitest";
import { SubmitClaimForVerificationCommandSchema } from "../src/generated/types.js";

describe("SubmitClaimForVerification command schema", () => {
  it("accepts empty input because no fields are required", () => {
    const r = SubmitClaimForVerificationCommandSchema.safeParse({});
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof SubmitClaimForVerificationCommandSchema.safeParse).toBe("function");
  });
});
