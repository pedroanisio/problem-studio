// The reconciliation policy — ADR-0027 (A5).
//
// A4 decides what has *diverged*. This decides what may be *done about it*,
// which is a different and more dangerous question: the derivation reads, this
// acts on epistemic state. A false positive here does not produce a noisy
// report — it demotes real knowledge.
//
// Separated from the route for the same reason `planSweepDemotions` is: the
// decisions are the hard part, they are decidable from the findings alone, and
// they must be testable without standing up a ledger. Some of the states this
// reasons about cannot even be BUILT through the API — a cycle is refused by the
// write gate, which is precisely why a detector for it exists — so a route test
// could never reach the branch that decides what to do about one.
//
// Three rules, each guarding a specific way this could damage the ledger:
//
//   1. **Demote to OPN, never RFT.** Unsupported is not false. A claim whose
//      evidence was voided has lost its standing, not acquired a refutation;
//      writing RFT would assert something the record does not support — the same
//      defect this plan exists to remove, in reverse.
//
//   2. **Quarantine, not demote, when the defect is STRUCTURAL.** A claim whose
//      premise nobody disposed is not itself unsupported; its SUPPORT is
//      inadmissible. ADR-0014's quarantine — unusable as a premise until
//      resolved — says exactly that and nothing more.
//
//   3. **No action without a target.** A cycle implicates every member equally.
//      Picking one to demote is arbitrary, and demoting all of them could empty
//      a problem over a single bad edge. It is reported and repaired by hand.

import type { ConformanceFinding } from "./conformance.js";
import type { LawId } from "./laws.js";

/** What a run may do about one finding. */
export type ReconcileActionKind = "reported" | "demoted" | "quarantined";

export type ReconcilePosture = "report" | "enforce";

export interface ReconcileAction {
  readonly law: LawId;
  readonly rule: string;
  readonly subjectType: ConformanceFinding["subjectType"];
  readonly subjectId: string;
  readonly affectedClaimId: string | null;
  readonly detail: string;
  readonly observed: string | null;
  readonly action: ReconcileActionKind;
  /** The status to write, or `null` when this action does not move the status. */
  readonly demoteTo: "OPN" | null;
}

/**
 * Laws whose divergence is decisive about the CLAIM'S OWN STATUS: the record
 * attached to this claim does not support what the claim says about itself.
 * There is exactly one honest correction — take the status away.
 */
const AUTHORITATIVE: ReadonlySet<LawId> = new Set<LawId>([
  "C2",
  "ADR-0011:evidence-lifecycle",
  "ADR-0011:evidence-strength",
]);

/**
 * Laws whose divergence is about the SUPPORT STRUCTURE, not the claim. The claim
 * may well be true; what is wrong is that something inadmissible is holding it
 * up. Demoting it would assert something the record does not say.
 */
const STRUCTURAL: ReadonlySet<LawId> = new Set<LawId>([
  "VISION:methodic-doubt",
  "VISION:contradiction",
]);

/**
 * Plan one action per finding, in the order given.
 *
 * Order is preserved because a reconciliation run diffs against the previous
 * one; reordering would make every run look like it had found something new.
 *
 * Pure — the findings are never mutated.
 */
export function planReconciliation(
  findings: readonly ConformanceFinding[],
  posture: ReconcilePosture,
): ReconcileAction[] {
  const base = (f: ConformanceFinding, action: ReconcileActionKind, demoteTo: "OPN" | null): ReconcileAction => ({
    law: f.law,
    rule: f.rule,
    subjectType: f.subjectType,
    subjectId: f.subjectId,
    affectedClaimId: f.affectedClaimId,
    detail: f.detail,
    observed: f.observed,
    action,
    demoteTo,
  });

  if (posture === "report") return findings.map((f) => base(f, "reported", null));

  // A claim is acted on ONCE, however many findings name it: two findings about
  // one claim describe a single state change, and acting twice would write a
  // second audit row for something that happened once.
  //
  // Demotion wins over quarantine when both apply, because it is the stronger
  // statement and subsumes it: a claim that has lost its VRF cannot serve as a
  // premise on the strength of a status it no longer holds.
  const demoted = new Set<string>();
  for (const f of findings) {
    if (f.affectedClaimId !== null && AUTHORITATIVE.has(f.law)) demoted.add(f.affectedClaimId);
  }

  const acted = new Set<string>();
  return findings.map((f) => {
    // Rule 3: no action without a target.
    if (f.affectedClaimId === null) return base(f, "reported", null);

    if (AUTHORITATIVE.has(f.law)) {
      if (acted.has(f.affectedClaimId)) return base(f, "reported", null);
      acted.add(f.affectedClaimId);
      return base(f, "demoted", "OPN"); // Rule 1.
    }

    if (STRUCTURAL.has(f.law)) {
      // A claim already being demoted is not additionally quarantined.
      if (demoted.has(f.affectedClaimId) || acted.has(f.affectedClaimId)) return base(f, "reported", null);
      acted.add(f.affectedClaimId);
      return base(f, "quarantined", null); // Rule 2.
    }

    // A law with no declared policy is REPORTED, never guessed at. New laws
    // arrive with detectors before anyone has decided what to do about them,
    // and inventing an action would be worse than saying nothing.
    return base(f, "reported", null);
  });
}
