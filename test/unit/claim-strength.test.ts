// TDD (red) — ADR-0012: strength propagation (VISION v2). strength(S) = min
// over members and the claim's own valid evidence; strength_now(claim) = max
// over surviving sets. Order (from the vision's tier listing; cited is never
// silently equal to a rerun): witnessed > checked > measured > cited.
import { describe, expect, it } from "vitest";

import { deriveClaimStrengths } from "../../src/domain/claim-strength.js";

const claim = (id: string) => ({ id, qualityStatus: "VRF" });
const ev = (claimId: string, strength: string | null, lifecycle = "valid", supports = true) => ({
  claimId,
  strength,
  lifecycle,
  supports,
});

describe("deriveClaimStrengths", () => {
  it("a leaf claim's strength is the max over its VALID supporting evidence", () => {
    const strengths = deriveClaimStrengths({
      claims: [claim("A")],
      relationships: [],
      justificationSets: [],
      evidence: [ev("A", "cited"), ev("A", "checked"), ev("A", "witnessed", "voided")],
    });
    expect(strengths.get("A")).toBe("checked");
  });

  it("voided, contrary, and strength-less evidence contribute nothing", () => {
    const strengths = deriveClaimStrengths({
      claims: [claim("A")],
      relationships: [],
      justificationSets: [],
      evidence: [ev("A", "witnessed", "voided"), ev("A", "witnessed", "valid", false), ev("A", null)],
    });
    expect(strengths.get("A")).toBeUndefined();
  });

  it("strength is min through a set (a cited link caps a witnessed parent)", () => {
    const strengths = deriveClaimStrengths({
      claims: [claim("A"), claim("B")],
      relationships: [],
      justificationSets: [{ id: "s1", claimId: "A", members: ["B"] }],
      evidence: [ev("A", "witnessed"), ev("B", "cited")],
    });
    expect(strengths.get("B")).toBe("cited");
    expect(strengths.get("A")).toBe("cited");
  });

  it("strength is max across sets (the best route carries the claim)", () => {
    const strengths = deriveClaimStrengths({
      claims: [claim("A"), claim("B"), claim("C")],
      relationships: [],
      justificationSets: [
        { id: "s1", claimId: "A", members: ["B"] },
        { id: "s2", claimId: "A", members: ["C"] },
      ],
      evidence: [ev("A", "witnessed"), ev("B", "cited"), ev("C", "checked")],
    });
    expect(strengths.get("A")).toBe("checked");
  });

  it("the implicit depends_on set participates when no explicit sets exist", () => {
    const strengths = deriveClaimStrengths({
      claims: [claim("A"), claim("B")],
      relationships: [{ fromClaimId: "A", toClaimId: "B", type: "depends_on" }],
      justificationSets: [],
      evidence: [ev("A", "witnessed"), ev("B", "measured")],
    });
    expect(strengths.get("A")).toBe("measured");
  });
});
