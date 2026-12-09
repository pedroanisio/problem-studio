// TDD (red) — ADR-0011: the evidence-strength tier mapping (VISION v2
// "Evidence has strength"). Strength is a property of HOW the evidence was
// obtained: witnessed (line-by-line checkable), checked (machine rerun),
// measured (environment-bound observation), cited (pinned external source).
// The default tier derives from the FRAME evidence type; E:HEU/E:NIL carry no
// admissible strength; nothing defaults to `measured` (an environment binding
// must be authored, never assumed).
import { describe, expect, it } from "vitest";

import { deriveEvidenceStrength, EVIDENCE_STRENGTHS, EVIDENCE_TYPES } from "../../src/domain/frame-core.js";

describe("deriveEvidenceStrength", () => {
  it("maps every proof-like type to witnessed", () => {
    for (const t of ["E:PRF", "E:DRV", "E:WIT", "E:CTR"]) {
      expect(deriveEvidenceStrength(t), t).toBe("witnessed");
    }
  });

  it("maps machine-rerunnable types to checked", () => {
    for (const t of ["E:CMP", "E:ENM", "E:COD"]) {
      expect(deriveEvidenceStrength(t), t).toBe("checked");
    }
  });

  // ADR-0035: E:AUT is "authority without proof" — a citation, not a rerun.
  it("maps external-source and authority types to cited", () => {
    for (const t of ["E:REF", "E:RCL", "E:AUT"]) {
      expect(deriveEvidenceStrength(t), t).toBe("cited");
    }
  });

  it("heuristic and nil evidence carry NO default strength", () => {
    expect(deriveEvidenceStrength("E:HEU")).toBeNull();
    expect(deriveEvidenceStrength("E:NIL")).toBeNull();
  });

  it("never defaults to measured, and covers every evidence type explicitly", () => {
    for (const t of EVIDENCE_TYPES) {
      expect(deriveEvidenceStrength(t), t).not.toBe("measured");
    }
    expect(EVIDENCE_STRENGTHS).toEqual(["witnessed", "checked", "measured", "cited"]);
  });
});
