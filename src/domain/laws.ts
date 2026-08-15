// The law registry — ADR-0024 (A1).
//
// Every epistemic law this API enforces, in one place, as DATA.
//
// Before this, the laws existed as thirteen gate functions and fifteen `law:`
// string literals scattered through the write path. An agent that received
// `law: "VISION:methodic-doubt"` in a refusal had nowhere to resolve it, no
// operator could list what the system enforces without reading the source, and
// nothing stopped a gate emitting a law value that appeared in no documentation.
//
// This is the codebase's own idiom, not an invention. `TOOL_REGISTRY` is
// documented as "data, not code. One source drives three consumers";
// `ERROR_REGISTRY` drives the taxonomy, the OpenAPI enum and the factories. A
// law list maintained separately from the gates would drift exactly as the RLS
// proof once did, listing three tables it never seeded.
//
// One source, six consumers:
//   enforcement  — `ErrorExtra.law` is typed `LawId`, so a typo is a build error
//   detection    — `detector` names the conformance check (A4 fills these)
//   telemetry    — `metric` is the Prometheus label (A2)
//   audit        — the law that caused a system-derived mutation (A3)
//   docs         — served at GET /frame/laws
//   parity       — the guard that fails the build on a gap (A7)
//
// `detector` and `backstop` are deliberately honest today: nothing detects a
// violation written around the gate, and no database constraint holds any of
// these. Declaring the gap is the point — a registry that implied coverage it
// does not have would be the defect this whole plan exists to remove.

export interface Law {
  /** Human title. What the rule is, in one line. */
  readonly title: string;
  /** The ADR or vision section that introduced it. Never invented. */
  readonly source: string;
  /** The `violations[].rule` values a refusal under this law can carry. */
  readonly rules: readonly string[];
  /** The gate(s) that enforce it in the write path. */
  readonly enforcedBy: string;
  /** The conformance check that detects a violation written AROUND the gate. */
  readonly detector: string | null;
  /** Whether a database constraint holds it independently of the application. */
  readonly backstop: boolean;
  /** Prometheus label value — sanitized, stable, unique. */
  readonly metric: string;
}

export const LAW_REGISTRY = {
  C2: {
    title: "Verification Law — a claim reaches a proved state only through admissible evidence and a recorded verification",
    source: "FRAME-VISION §Admission Rule (Evidence); enforced invariant C2",
    rules: ["claim-evidence-law", "claim-verification-record"],
    enforcedBy: "enforceClaimEvidenceLaw",
    detector: null,
    backstop: false,
    metric: "c2_verification",
  },
  C5: {
    title: "Acyclic support — no claim may support itself through any chain of justification",
    source: "FRAME-VISION §Admission Rule (Order); enforced invariant C5",
    rules: ["claim-dag-acyclic", "justification-acyclic"],
    enforcedBy: "enforceClaimRelationshipDag, enforceJustificationAcyclicity",
    detector: null,
    backstop: false,
    metric: "c5_acyclic",
  },
  "VISION:methodic-doubt": {
    title: "Use forces disposition — an unreviewed claim may not serve as a premise, and the acting session must be named",
    source: "FRAME-VISION §Review Must Be Bounded to Be Real; ADR-0013, ADR-0021",
    rules: ["use-forces-disposition", "session-required"],
    enforcedBy: "enforceDispositionGate",
    detector: null,
    backstop: false,
    metric: "methodic_doubt",
  },
  "VISION:contradiction": {
    title: "Contradiction is an event — both parties are quarantined and unusable as premises until resolved",
    source: "FRAME-VISION §Contradiction Is an Event; ADR-0014",
    rules: ["conflict-quarantine", "conflict-already-resolved", "conflict-edge-required"],
    enforcedBy: "enforceQuarantineGate, raiseConflict",
    detector: null,
    backstop: false,
    metric: "contradiction",
  },
  "VISION:merge": {
    title: "Merge is union by content — a problem may not merge into itself",
    source: "FRAME-VISION §Merging Maps",
    rules: ["self-merge"],
    enforcedBy: "mergeProblem",
    detector: null,
    backstop: false,
    metric: "merge",
  },
  "ADR-0003:claim-transition-matrix": {
    title: "Trusted knowledge falls only to counter-evidence or supersession, never to a rewrite",
    source: "ADR-0003 §claim transition matrix",
    rules: ["claim-transition-matrix"],
    enforcedBy: "claimTransitionErrors",
    detector: null,
    backstop: false,
    metric: "claim_transition_matrix",
  },
  "ADR-0003:claim-state-legality": {
    title: "A claim's quality, lifecycle phase and status must form a legal combination",
    source: "ADR-0003 §claim state legality",
    rules: ["claim-state-legality", "confidence-level-derived", "lifecycle-status-derived"],
    enforcedBy: "claimStateErrors",
    detector: null,
    backstop: false,
    metric: "claim_state_legality",
  },
  "ADR-0003:transition-provenance": {
    title: "Provenance is declared, never inferred — a state transition names the agent that made it",
    source: "ADR-0003 §transition provenance",
    rules: ["transition-provenance-required"],
    enforcedBy: "applyUpdate (lifecycleAudit)",
    detector: null,
    backstop: false,
    metric: "transition_provenance",
  },
  "ADR-0008:grounded-obstruction-triage": {
    title: "An obstruction is triaged against grounded evidence, and a defeat edge must be bipartite",
    source: "ADR-0008 §grounded obstruction triage",
    rules: ["bipartite-defeat", "obstruction-triage"],
    enforcedBy: "enforceObstructionTriage",
    detector: null,
    backstop: false,
    metric: "obstruction_triage",
  },
  "ADR-0011:evidence-lifecycle": {
    title: "Voided evidence is terminal and must record what failed — a bad harness never returns",
    source: "ADR-0011 §evidence lifecycle; FRAME-VISION §Epistemic Lifecycle",
    rules: ["evidence-void-note-required", "evidence-void-terminal"],
    enforcedBy: "enforceEvidenceDiscipline",
    detector: null,
    backstop: false,
    metric: "evidence_lifecycle",
  },
  "ADR-0011:evidence-strength": {
    title: "Evidence carries strength; `measured` binds its environment, and a claim's declared floor gates its verification",
    source: "ADR-0011 §evidence strength; FRAME-VISION §Evidence has strength",
    rules: ["evidence-strength-environment", "min-strength-not-met"],
    enforcedBy: "enforceMinStrength, enforceEvidenceDiscipline",
    detector: null,
    backstop: false,
    metric: "evidence_strength",
  },
  "ADR-0011:falsifier-admission": {
    title: "No claim without a falsifier, and a falsifier that restates the claim is vacuous by construction",
    source: "ADR-0011 §falsifier admission; FRAME-VISION §No claim without a falsifier",
    rules: ["falsifier-admission"],
    enforcedBy: "falsifierErrors",
    detector: null,
    backstop: false,
    metric: "falsifier_admission",
  },
  "FRAME:problem-verdict": {
    title: "A problem's verdict is derived from its clauses, not asserted independently",
    source: "FRAME-VISION §Structural Interpretation (derived, not asserted)",
    rules: ["problem-verdict-law"],
    enforcedBy: "enforceProblemVerdictLaw",
    detector: null,
    backstop: false,
    metric: "problem_verdict",
  },
  "FRAME:session-boundary": {
    title: "No claim may cross a session boundary in a transient VRF×CTD state",
    source: "FRAME-VISION §Clean-Slate Session Start",
    rules: ["session-boundary-stability"],
    enforcedBy: "enforceSessionBoundaryLaw",
    detector: null,
    backstop: false,
    metric: "session_boundary",
  },
  "reference-policy:STRICT": {
    title: "A STRICT reference must resolve — a write may not point at a row that does not exist",
    source: "docs/referential-integrity-architecture.md",
    rules: ["reference-exists"],
    enforcedBy: "assertReferencesExist",
    detector: null,
    backstop: false,
    metric: "reference_policy",
  },
} as const satisfies Record<string, Law>;

/**
 * The law identifiers, as a type.
 *
 * `ErrorExtra.law` is typed `LawId | null`, so a gate that emits a law outside
 * this registry is a BUILD failure rather than an envelope an agent cannot
 * resolve. That is the compile-time half of the guarantee; the runtime half is
 * the drift test that scans the source in both directions.
 */
export type LawId = keyof typeof LAW_REGISTRY;

export const LAW_IDS = Object.keys(LAW_REGISTRY) as LawId[];

/** Resolve a law by id. Returns undefined for anything not in the registry. */
export function lawById(id: string): Law | undefined {
  return Object.hasOwn(LAW_REGISTRY, id) ? LAW_REGISTRY[id as LawId] : undefined;
}

/**
 * Coverage, stated rather than implied.
 *
 * "No divergence found" over a law nothing checks is the same lie this project
 * exists to remove, in a nicer format — so the counts are published next to the
 * laws themselves.
 */
export function lawCoverage(): { total: number; withDetector: number; withBackstop: number; undetected: LawId[] } {
  const undetected = LAW_IDS.filter((id) => LAW_REGISTRY[id].detector === null);
  return {
    total: LAW_IDS.length,
    withDetector: LAW_IDS.length - undetected.length,
    withBackstop: LAW_IDS.filter((id) => LAW_REGISTRY[id].backstop).length,
    undetected,
  };
}
