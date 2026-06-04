// SPECFORGE:GENERATED — RefuteClaim command schema test
import { describe, it, expect } from "vitest";
import { RefuteClaimCommandSchema } from "../src/generated/types.js";

describe("RefuteClaim command schema", () => {
  it("accepts empty input because no fields are required", () => {
    const r = RefuteClaimCommandSchema.safeParse({});
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof RefuteClaimCommandSchema.safeParse).toBe("function");
  });
});
