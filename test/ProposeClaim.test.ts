// SPECFORGE:GENERATED — ProposeClaim command schema test
// Updated: the create command now carries the Claim entity's client-supplied
// fields; lifecycleState defaults to "proposed".
import { describe, it, expect } from "vitest";
import { ProposeClaimCommandSchema } from "../src/generated/types.js";

describe("ProposeClaim command schema", () => {
  it("rejects empty input because required fields are missing", () => {
    const r = ProposeClaimCommandSchema.safeParse({});
    expect(r.success).toBe(false);
  });
  it("accepts a complete payload and defaults lifecycleState to 'proposed'", () => {
    const r = ProposeClaimCommandSchema.safeParse({
      problemId: "p1",
      statement: "S",
      domainContext: "dc",
      kind: "existence",
      confidence: "low",
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.lifecycleState).toBe("proposed");
  });
  it("is callable", () => {
    expect(typeof ProposeClaimCommandSchema.safeParse).toBe("function");
  });
});
