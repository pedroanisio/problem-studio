// TDD (red) — the ledger cannot tell DECLARED evidence from EXECUTED evidence.
//
// FRAME-VISION §Preserve Everything That Matters commits to keeping "every
// execution", and says the objective is to preserve "not merely the conclusion,
// but the PATH that produced the conclusion". The schema nearly delivers it:
// `trial_artifacts` carries `trialId` with content, bundle digests and manifest
// roots, so an execution keeps its outputs. Claims carry evidence.
//
// The join is missing in exactly one place: **evidence has no link to the
// execution that produced it.** So thirteen `E:CMP` rows behind one trial and
// thirteen assertions typed by hand are the same shape in the database, and no
// query can separate them. That is not a gate failing — there is no gate, and
// nothing to build one from.
//
// FRAME-VISION §Verifiers are claims too states the second half:
//
//   "two independent methods where feasible … canaries in both directions —
//    accept known-good inputs, reject known-bad ones … a verifier without a
//    canary battery is itself an `open` claim, and everything it 'proves'
//    inherits that."
//
// None of that is implemented. `trials` records execution, outcome, failure
// mode, insights, residue — and no battery. So `checked` evidence is admitted on
// the strength of its TYPE LABEL: the grade asserts a KIND of work, never an
// INSTANCE of validated work.
//
// These are the two pure predicates that make both measurable. They REPORT and
// nothing more: gating before the data exists would refuse legitimate work, and
// the vision's own discipline is to lint what it cannot yet make unrepresentable.
import { describe, expect, it } from "vitest";

import {
  EXECUTION_BACKED_EVIDENCE,
  canaryBatteryStatus,
  canaryLint,
  unlinkedExecutionEvidence,
  type Canary,
} from "../../src/domain/execution-provenance.js";

const ev = (over: Partial<{ id: string; evidenceType: string | null; trialId: string | null; lifecycle: string }> = {}) => ({
  id: "e1",
  evidenceType: "E:CMP",
  trialId: null,
  lifecycle: "valid",
  ...over,
});

const canary = (over: Partial<Canary> = {}): Canary => ({
  name: "known-good",
  direction: "accept",
  passed: true,
  ...over,
});

/** A battery the vision would accept: both directions present, all passing. */
const BOTH_WAYS: Canary[] = [
  canary({ name: "accepts a known-good input", direction: "accept" }),
  canary({ name: "rejects a known-bad input", direction: "reject" }),
];

describe("which evidence types assert that a machine actually ran", () => {
  it("counts computation and enumeration as execution-backed", () => {
    // Deliberately narrow. E:CMP and E:ENM are unambiguously machine runs;
    // E:PRF may be a hand derivation and E:REF/E:RCL/E:AUT are citations or
    // authority. A wider set would report legitimate evidence as unlinked and
    // train its reader to ignore the lint.
    expect(EXECUTION_BACKED_EVIDENCE.has("E:CMP")).toBe(true);
    expect(EXECUTION_BACKED_EVIDENCE.has("E:ENM")).toBe(true);
  });

  it("does NOT count hand derivations, citations or authority", () => {
    for (const t of ["E:PRF", "E:REF", "E:RCL", "E:AUT", "E:HEU", "E:NIL", "E:CTR", "E:WIT", "E:DRV"]) {
      expect(EXECUTION_BACKED_EVIDENCE.has(t), `${t} must not require a trial`).toBe(false);
    }
  });
});

describe("unlinkedExecutionEvidence", () => {
  it("reports an E:CMP row with no trial behind it", () => {
    expect(unlinkedExecutionEvidence([ev({ id: "e1", evidenceType: "E:CMP", trialId: null })])).toEqual(["e1"]);
  });

  it("reports an E:ENM row with no trial behind it", () => {
    expect(unlinkedExecutionEvidence([ev({ id: "e2", evidenceType: "E:ENM", trialId: null })])).toEqual(["e2"]);
  });

  it("says nothing about an execution row that names its trial", () => {
    expect(unlinkedExecutionEvidence([ev({ evidenceType: "E:CMP", trialId: "t1" })])).toEqual([]);
  });

  it("says nothing about a hand derivation or a citation", () => {
    // The false-positive guard. A proof read line by line and a pinned citation
    // legitimately have no execution; flagging them would make the lint noise.
    expect(
      unlinkedExecutionEvidence([
        ev({ id: "a", evidenceType: "E:PRF", trialId: null }),
        ev({ id: "b", evidenceType: "E:REF", trialId: null }),
        ev({ id: "c", evidenceType: "E:AUT", trialId: null }),
      ]),
    ).toEqual([]);
  });

  it("ignores VOIDED evidence — it is already not support", () => {
    // ADR-0011 makes voiding terminal. Reporting a voided row as unlinked would
    // double-count a claim's problem under two different lints.
    expect(
      unlinkedExecutionEvidence([ev({ evidenceType: "E:CMP", trialId: null, lifecycle: "voided" })]),
    ).toEqual([]);
  });

  it("tolerates a null evidence type", () => {
    expect(unlinkedExecutionEvidence([ev({ evidenceType: null, trialId: null })])).toEqual([]);
  });

  it("returns ids sorted, so a report diffs cleanly against the previous run", () => {
    const rows = [
      ev({ id: "e3", evidenceType: "E:CMP" }),
      ev({ id: "e1", evidenceType: "E:ENM" }),
      ev({ id: "e2", evidenceType: "E:CMP" }),
    ];
    expect(unlinkedExecutionEvidence(rows)).toEqual(["e1", "e2", "e3"]);
  });

  it("is pure — the rows it is given are not mutated", () => {
    const rows = [ev({ evidenceType: "E:CMP" })];
    const before = JSON.stringify(rows);
    unlinkedExecutionEvidence(rows);
    expect(JSON.stringify(rows)).toBe(before);
  });
});

describe("canaryBatteryStatus — 'canaries in both directions'", () => {
  it("accepts a battery that accepts a known-good AND rejects a known-bad", () => {
    expect(canaryBatteryStatus(BOTH_WAYS)).toBe("complete");
  });

  it("calls a missing battery ABSENT", () => {
    expect(canaryBatteryStatus(null)).toBe("absent");
    expect(canaryBatteryStatus(undefined)).toBe("absent");
    expect(canaryBatteryStatus([])).toBe("absent");
  });

  it("calls a one-directional battery INCOMPLETE, not complete", () => {
    // The rule the vision states is BOTH directions. A verifier that only
    // accepts known-good inputs has not been shown to reject anything — which
    // is the half that catches a verifier that says yes to everything.
    expect(canaryBatteryStatus([canary({ direction: "accept" })])).toBe("incomplete");
    expect(canaryBatteryStatus([canary({ direction: "reject" })])).toBe("incomplete");
  });

  it("calls a battery with any failing canary FAILING, whichever direction", () => {
    expect(canaryBatteryStatus([...BOTH_WAYS, canary({ passed: false })])).toBe("failing");
    expect(
      canaryBatteryStatus([canary({ direction: "accept" }), canary({ direction: "reject", passed: false })]),
    ).toBe("failing");
  });

  it("reports FAILING ahead of INCOMPLETE — a failure is the louder fact", () => {
    // One accept canary that failed: both defects hold. The reader needs to see
    // that the verifier got a known answer wrong before being told the battery
    // is one-directional.
    expect(canaryBatteryStatus([canary({ direction: "accept", passed: false })])).toBe("failing");
  });

  it("is unmoved by repetition — five accepts are still one direction", () => {
    // FRAME-VISION §Evidence has strength: "strength never increases by
    // repetition, restatement, or consensus." The same holds for a battery.
    const many = Array.from({ length: 5 }, (_, i) => canary({ name: `a${i}`, direction: "accept" }));
    expect(canaryBatteryStatus(many)).toBe("incomplete");
  });
});

describe("canaryLint over a problem's trials", () => {
  const trial = (id: string, canaries: Canary[] | null) => ({ id, canaries });

  it("partitions trials by battery status", () => {
    const lint = canaryLint([
      trial("ok", BOTH_WAYS),
      trial("none", null),
      trial("one-way", [canary({ direction: "accept" })]),
      trial("bad", [...BOTH_WAYS, canary({ passed: false })]),
    ]);
    expect(lint.absent).toEqual(["none"]);
    expect(lint.incomplete).toEqual(["one-way"]);
    expect(lint.failing).toEqual(["bad"]);
  });

  it("says nothing when every trial carries a passing two-way battery", () => {
    expect(canaryLint([trial("a", BOTH_WAYS), trial("b", BOTH_WAYS)])).toEqual({
      absent: [],
      incomplete: [],
      failing: [],
    });
  });

  it("sorts each bucket, so a report diffs cleanly", () => {
    const lint = canaryLint([trial("z", null), trial("a", null), trial("m", null)]);
    expect(lint.absent).toEqual(["a", "m", "z"]);
  });

  it("tolerates a malformed canary array without throwing", () => {
    // `canaries` is jsonb. A row written before the field was typed, or by a
    // direct database writer, must not be able to fault a sweep.
    const lint = canaryLint([
      { id: "junk", canaries: [{ nonsense: true }] as never },
      { id: "str", canaries: "not-an-array" as never },
    ]);
    expect(lint.absent).toContain("str");
    expect(() => canaryLint([{ id: "x", canaries: undefined as never }])).not.toThrow();
  });
});
