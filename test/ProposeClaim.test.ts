// SPECFORGE:GENERATED — ProposeClaim command schema test
import { describe, it, expect } from "vitest";
import { ProposeClaimCommandSchema } from "../src/generated/types.js";

describe("ProposeClaim command schema", () => {
  it("accepts empty input because no fields are required", () => {
    const r = ProposeClaimCommandSchema.safeParse({});
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof ProposeClaimCommandSchema.safeParse).toBe("function");
  });
});
