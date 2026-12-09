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

export interface LawBackstop {
  /** The constraint or trigger name, as it appears in `drizzle/` and in psql. */
  readonly constraint: string;
  /**
   * `full` — the constraint is a logically exact translation of the gate.
   * `partial` — it holds a proper subset. Never optimistic: a law is `partial`
   * unless the equivalence has actually been checked clause by clause.
   */
  readonly scope: "full" | "partial";
  /** What it holds and, explicitly, what it does not. */
  readonly note: string;
}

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
  /**
   * The database constraint that holds this law independently of the
   * application, or `null` when nothing does.
   *
   * This was a `boolean` and it was WRONG — it read `false` for all fifteen
   * laws, and A3's migration work found three that already had constraints in
   * `drizzle/`. Publishing a gap that is partly closed is the same failure as
   * publishing coverage that does not exist; both make the registry a worse
   * guide than reading the source. A boolean also could not express the thing
   * that actually matters here, which is that every one of these constraints
   * holds SOME of its law and none holds all of it.
   */
  readonly backstop: LawBackstop | null;
  /** Prometheus label value — sanitized, stable, unique. */
  readonly metric: string;
}

export const LAW_REGISTRY = {
  C2: {
    title: "Verification Law — a claim reaches a proved state only through admissible evidence and a recorded verification",
    source: "FRAME-VISION §Admission Rule (Evidence); enforced invariant C2",
    rules: ["claim-evidence-law", "claim-verification-record"],
    enforcedBy: "enforceClaimEvidenceLaw",
    detector: "deriveConformance (claim-evidence-law, claim-verification-record)",
    backstop: {
      constraint: "claims_evidence_backstop",
      scope: "partial",
      note:
        "A deferred constraint trigger (ADR-0029) holds the EXISTENCE half, raising "
        + "claim_requires_supporting_evidence or claim_requires_contrary_evidence: VRF/DRV needs at least "
        + "one non-voided supporting evidence row, RFT needs a contrary one. It does NOT hold the "
        + "evidence GRADE (E:HEU passes the trigger and fails the gate), the strength floor, or the "
        + "verification-record clause — reimplementing that grammar in PL/pgSQL would create a "
        + "second authority on evidence that drifts invisibly from the first.",
    },
    metric: "c2_verification",
  },
  C5: {
    title: "Acyclic support — no claim may support itself through any chain of justification",
    source: "FRAME-VISION §Admission Rule (Order); enforced invariant C5",
    rules: ["claim-dag-acyclic", "justification-acyclic"],
    enforcedBy: "enforceClaimRelationshipDag, enforceJustificationAcyclicity",
    detector: "deriveConformance (claim-dag-acyclic, justification-acyclic)",
    backstop: {
      constraint: "claim_relationships_no_self_ref",
      scope: "partial",
      note:
        "Blocks a claim relationship pointing at itself — the length-1 cycle, and only that. "
        + "A two-hop cycle, and every cycle formed through justification SETS rather than "
        + "relationship rows, is unconstrained by the database.",
    },
    metric: "c5_acyclic",
  },
  "VISION:methodic-doubt": {
    title: "Use forces disposition — an unreviewed claim may not serve as a premise, and the acting session must be named",
    source: "FRAME-VISION §Review Must Be Bounded to Be Real; ADR-0013, ADR-0021",
    rules: ["use-forces-disposition", "session-required"],
    enforcedBy: "enforceDispositionGate",
    detector: "deriveConformance (session-required, use-forces-disposition)",
    backstop: null,
    metric: "methodic_doubt",
  },
  "VISION:contradiction": {
    title: "Contradiction is an event — both parties are quarantined and unusable as premises until resolved",
    source: "FRAME-VISION §Contradiction Is an Event; ADR-0014",
    rules: ["conflict-quarantine", "conflict-already-resolved", "conflict-edge-required"],
    enforcedBy: "enforceQuarantineGate, raiseConflict",
    detector: "deriveConformance (conflict-quarantine)",
    backstop: null,
    metric: "contradiction",
  },
  "VISION:merge": {
    title: "Merge is union by content — a problem may not merge into itself",
    source: "FRAME-VISION §Merging Maps",
    rules: ["self-merge"],
    enforcedBy: "mergeProblem",
    detector: null,
    backstop: null,
    metric: "merge",
  },
  "ADR-0003:claim-transition-matrix": {
    title: "Trusted knowledge falls only to counter-evidence or supersession, never to a rewrite",
    source: "ADR-0003 §claim transition matrix",
    rules: ["claim-transition-matrix"],
    enforcedBy: "claimTransitionErrors",
    detector: null,
    backstop: null,
    metric: "claim_transition_matrix",
  },
  "ADR-0003:claim-state-legality": {
    title: "A claim's quality, lifecycle phase and status must form a legal combination",
    source: "ADR-0003 §claim state legality",
    rules: ["claim-state-legality", "confidence-level-derived", "lifecycle-status-derived"],
    enforcedBy: "claimStateErrors",
    detector: null,
    backstop: {
      constraint: "claims_legal_frame_state",
      scope: "partial",
      note:
        "A logically exact translation of `isLegalClaimState` (UNK→ACT, OPN→ACT|SUP, RFT→SUP), so "
        + "the `claim-state-legality` rule IS fully held in the database. The law's other two rules "
        + "— confidence-level-derived and lifecycle-status-derived — are not held at all.",
    },
    metric: "claim_state_legality",
  },
  "ADR-0003:transition-provenance": {
    title: "Provenance is declared, never inferred — a state transition names the agent that made it",
    source: "ADR-0003 §transition provenance",
    rules: ["transition-provenance-required"],
    enforcedBy: "applyUpdate (lifecycleAudit)",
    detector: null,
    backstop: null,
    metric: "transition_provenance",
  },
  "ADR-0008:grounded-obstruction-triage": {
    title: "An obstruction is triaged against grounded evidence, and a defeat edge must be bipartite",
    source: "ADR-0008 §grounded obstruction triage",
    rules: ["bipartite-defeat", "obstruction-triage"],
    enforcedBy: "enforceObstructionTriage",
    detector: null,
    backstop: null,
    metric: "obstruction_triage",
  },
  "ADR-0011:evidence-lifecycle": {
    title: "Voided evidence is terminal and must record what failed — a bad harness never returns",
    source: "ADR-0011 §evidence lifecycle; FRAME-VISION §Epistemic Lifecycle",
    rules: ["evidence-void-note-required", "evidence-void-terminal"],
    enforcedBy: "enforceEvidenceDiscipline",
    detector: "deriveConformance (evidence-void-terminal)",
    backstop: null,
    metric: "evidence_lifecycle",
  },
  "ADR-0011:evidence-strength": {
    title:
      "Evidence carries strength no higher than its type supports; `measured` binds its environment, and a claim's declared floor gates its verification",
    source: "ADR-0011 §evidence strength; ADR-0035 §strength cap; FRAME-VISION §Evidence has strength",
    rules: ["evidence-strength-environment", "evidence-strength-cap", "min-strength-not-met"],
    enforcedBy: "enforceMinStrength, enforceEvidenceDiscipline",
    detector: "deriveConformance (min-strength-not-met)",
    backstop: null,
    metric: "evidence_strength",
  },
  "ADR-0011:falsifier-admission": {
    title: "No claim without a falsifier, and a falsifier that restates the claim is vacuous by construction",
    source: "ADR-0011 §falsifier admission; FRAME-VISION §No claim without a falsifier",
    rules: ["falsifier-admission"],
    enforcedBy: "falsifierErrors",
    detector: null,
    backstop: null,
    metric: "falsifier_admission",
  },
  "FRAME:problem-verdict": {
    title:
      "A problem's verdict is derived from its clauses, each verdict-critical one read through the claim that establishes it, and V:SOL needs a canaried GT-3",
    source: "FRAME-VISION §Structural Interpretation (derived, not asserted); ADR-0035",
    rules: ["problem-verdict-law", "clause-satisfaction-unbacked"],
    enforcedBy: "enforceProblemVerdictLaw, enforceClauseSatisfaction",
    detector: null,
    backstop: {
      constraint: "problems_solved_requires_full_confidence",
      scope: "partial",
      note:
        "Holds ONE clause of ONE verdict: V:SOL requires verdictConfidence 1. V:SOL's other "
        + "clauses (no violated verdict-critical clause; every satisfied critical clause backed by an "
        + "established claim; a GT-3 gate record naming a canaried trial) and every "
        + "V:OPN / V:IMP / V:ENC requirement are unheld.",
    },
    metric: "problem_verdict",
  },
  "FRAME:session-boundary": {
    title: "No claim may cross a session boundary in a transient VRF×CTD state",
    source: "FRAME-VISION §Clean-Slate Session Start",
    rules: ["session-boundary-stability"],
    enforcedBy: "enforceSessionBoundaryLaw",
    detector: null,
    backstop: null,
    metric: "session_boundary",
  },
  "reference-policy:STRICT": {
    title: "A STRICT reference must resolve — a write may not point at a row that does not exist",
    source: "docs/architecture/referential-integrity-architecture.md",
    rules: ["reference-exists"],
    enforcedBy: "assertReferencesExist",
    detector: null,
    backstop: null,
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
export function lawCoverage(): {
  total: number;
  withDetector: number;
  withBackstop: number;
  fullBackstops: number;
  undetected: LawId[];
  unbacked: LawId[];
} {
  const undetected = LAW_IDS.filter((id) => LAW_REGISTRY[id].detector === null);
  const unbacked = LAW_IDS.filter((id) => LAW_REGISTRY[id].backstop === null);
  return {
    total: LAW_IDS.length,
    withDetector: LAW_IDS.length - undetected.length,
    withBackstop: LAW_IDS.length - unbacked.length,
    // Counted separately because it is the honest number. Three laws have a
    // constraint; NONE of the three is fully held by it, so a bare
    // `withBackstop: 3` would read as more coverage than exists.
    // The cast widens a literal type, it hides nothing: `as const` narrows every
    // scope to "partial", so tsc can PROVE this count is 0 today and rejects the
    // comparison outright. It is written this way so the number stays correct
    // when A9 adds the first full backstop, rather than being hard-coded to 0.
    fullBackstops: LAW_IDS.filter((id) => (LAW_REGISTRY[id].backstop as LawBackstop | null)?.scope === "full")
      .length,
    undetected,
    unbacked,
  };
}
