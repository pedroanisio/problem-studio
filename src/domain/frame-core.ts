import { canaryBatteryStatus } from "./execution-provenance.js";

export const QUALITY_STATUSES = ["VRF", "RCL", "ASR", "DRV", "CNJ", "UNK", "OPN", "RFT"] as const;
export const LIFECYCLE_PHASES = ["ACT", "CTD", "SUP", "VAC"] as const;
export const FRAME_LIFECYCLE_LABELS = ["asserted", "assumed", "proven", "refuted", "superseded"] as const;
export const FRAME_CONFIDENCE_LEVELS = ["speculative", "low", "moderate", "high", "verified"] as const;
export const EVIDENCE_TYPES = [
  "E:PRF",
  "E:CMP",
  "E:ENM",
  "E:REF",
  "E:DRV",
  "E:WIT",
  "E:RCL",
  "E:HEU",
  "E:AUT",
  "E:CTR",
  "E:NIL",
  "E:COD",
] as const;
export const CLAIM_RELATIONSHIP_TYPES = [
  "implies",
  "depends_on",
  "supports",
  "contradicts",
  "specializes",
  "refines",
] as const;
export const CLAUSE_TYPES = ["CL:UNV", "CL:EXT", "CL:POST", "CL:INV", "CL:PRE"] as const;
export const CLAUSE_STATUSES = ["CS:SAT", "CS:VIO", "CS:UCK", "CS:UPV"] as const;
export const PROBLEM_VERDICTS = ["V:SOL", "V:RUV", "V:IMP", "V:ENC", "V:OPN", "V:UNA"] as const;
export const NODE_VERDICTS = [
  "PROVED",
  "CONFIRMED",
  "PLAUSIBLE",
  "IMPLAUSIBLE",
  "REFUTED",
  "UNDETERMINED",
  "UNREACHABLE",
] as const;
export const OBSTRUCTION_KINDS = [
  "Algebraic",
  "NumberTheoretic",
  "Combinatorial",
  "Computational",
  "Cohomological",
  "Spectral",
] as const;
// ADR-0008 (grounded triage): the severity axis IS the RE-CRT obstruction-type
// axis — Blocking ≅ barrier (β=1), Partial ≅ conditional_barrier (β∈(0,1)),
// Bypass ≅ validated bypass (β=0, defeats barriers), OpenBypass ≅ unvalidated.
export const OBSTRUCTION_SEVERITIES = ["Blocking", "Partial", "Bypass", "OpenBypass"] as const;
export const REDUCTION_DIRECTIONS = ["Sufficient", "Necessary", "Equivalent"] as const;
export const FORMAL_MODEL_TYPES = [
  "presheaf",
  "spectral-sheaf",
  "cohomology",
  "galois-arithmetic",
  "variance-collapse",
  "solution-profile",
  "other",
] as const;
export const FORMAL_MODEL_STATUSES = ["Proved", "Framework", "Speculative"] as const;
// TRAIL v0.1.0 §10.2 freezes six statuses. FR:SOL is FRAME's seventh and its
// only extension to that family (ADR-0030): TRAIL has no member for a direction
// a trial has DISCHARGED, because a TO:SOL trial terminates its analysis with
// EPCL verdict V:SOL and the frontier stops being the interesting object. FRAME
// keeps the frontier readable after a solve, so the state needs a name — and
// without one it fell through to FR:UNT, reporting a solved route as never
// attempted. The extension is declared, never backported into trail.ttl:
// `npm run gen:frame-trail-align` emits it as `# FRAME-only: FR:SOL`.
export const FRONTIER_STATUSES = ["FR:UNT", "FR:VIA", "FR:PRM", "FR:DED", "FR:BLK", "FR:RTY", "FR:SOL"] as const;
export const STRATEGY_TYPES = [
  "ST:CON",
  "ST:RED",
  "ST:DEC",
  "ST:SEA",
  "ST:PRB",
  "ST:ALG",
  "ST:OBS",
  "ST:BND",
  "ST:ANA",
  "ST:DEL",
  "ST:VER",
] as const;
export const BREAKTHROUGH_OPERATORS = ["SBO-1", "SBO-2", "SBO-3", "SBO-4", "SBO-5", "SBO-6", "SBO-7", "GBO-1", "GBO-2"] as const;
export const DECOMPOSITION_RULES = ["LDR-1", "LDR-2", "LDR-3", "LDR-4", "LDR-5", "LDR-6", "LDR-7", "GEN-1", "GEN-2"] as const;
export const ANY_OPERATORS = [...BREAKTHROUGH_OPERATORS, ...DECOMPOSITION_RULES] as const;
// BCP-VOCAB §6.1 partitions BREAKTHROUGH_OPERATORS into the structural operators
// (SBO-*, which transform a layer of S and may be CL:PRI) and the generative
// operators (GBO-*, which describe HOW a move was found and are only ever CL:GEN).
export const STRUCTURAL_OPERATORS = ["SBO-1", "SBO-2", "SBO-3", "SBO-4", "SBO-5", "SBO-6", "SBO-7"] as const;
export const GENERATIVE_OPERATORS = ["GBO-1", "GBO-2"] as const;
// The six problem-system layers (BCP-VOCAB §3.1 / frame-vocabulary §9), the
// target of a structural operator and of a classification assignment.
export const S_LAYERS = ["S:O", "S:A", "S:R", "S:C", "S:I", "S:M"] as const;
// BCP-VOCAB §6.3 operational-core code families (enforced contract).
export const ASSIGNMENT_STATUSES = ["VRF", "DRV", "CNJ", "DISPUTED"] as const;
export const CLASSIFICATION_LABELS = ["CL:PRI", "CL:SEC", "CL:GEN", "CL:UNC", "CL:DIS"] as const;
export const MBC_CONDITIONS = ["MBC-1", "MBC-2", "MBC-3", "MBC-4"] as const;
export const NQ_CODES = ["NQ:WFR", "NQ:CNF", "NQ:ENG", "NQ:REF"] as const;
export const TRIAL_OUTCOMES = ["TO:SOL", "TO:PAR", "TO:FAL", "TO:EXC", "TO:DEF", "TO:SUP"] as const;
export const FAILURE_MODE_CODES = ["FM:SUN", "FM:SIN", "FM:PRE", "FM:EXE", "FM:EXI", "FM:CPX", "FM:KNG", "FM:UND"] as const;
export const FAULT_TYPES = ["Strategy", "Execution", "Neither", "Unknown"] as const;
export const HALT_REASONS = ["HR:CMP", "HR:CTR", "HR:CPX", "HR:DEP", "HR:ERR", "HR:INF", "HR:ABN", "HR:EXT"] as const;
export const NOVELTY_CODES = ["NV:NEW", "NV:VAR", "NV:RTY", "NV:ISO"] as const;
export const INSIGHT_TYPES = ["IN:EXC", "IN:CST", "IN:RED", "IN:BND", "IN:STR", "IN:TOL", "IN:NEG", "IN:BRG"] as const;
export const INSIGHT_SCOPES = ["IS:LOC", "IS:FAM", "IS:UNI", "IS:TRN"] as const;
export const ARTIFACT_TYPES = ["AR:PSL", "AR:CMP", "AR:PRF", "AR:COD", "AR:RED", "AR:DAT", "AR:FRM"] as const;
export const TOOL_CLASSES = ["TL:CAS", "TL:FV", "TL:LIT", "TL:SAT", "TL:STO"] as const;
export const GATE_CODES = ["GT-1", "GT-2", "GT-3", "GT-4", "GT-5"] as const;
export const FORMALIZATION_LEVELS = ["FL-0", "FL-1", "FL-2", "FL-3", "FL-4"] as const;
export const TERMINATION_REASONS = ["TM-1", "TM-2", "TM-3", "TM-4", "TM-5", "TM-6"] as const;
export const COMPOSITION_PATTERNS = ["CP-1", "CP-2", "CP-3", "CP-4", "CP-5", "CP-6"] as const;
export const RANKS = ["HIGH", "MEDIUM", "LOW"] as const;
export const FACT_KINDS = ["given", "definitional", "constraint", "derived"] as const;
export const PEER_REVIEW_STATUSES = ["peer-reviewed", "preprint", "unpublished", "database", "synthesis"] as const;
export const WATCH_TRIGGER_KINDS = [
  "object-found",
  "object-excluded",
  "frontier-advance",
  "peer-review",
  "new-construction",
  "other",
] as const;
export const WATCH_EFFECTS = [
  "solves-problem",
  "unblocks-direction",
  "excludes-direction",
  "advances-frontier",
  "confirms-fact",
  "refutes-fact",
] as const;
export const WATCH_STATUSES = ["pending", "triggered", "dismissed"] as const;

export type QualityStatus = (typeof QUALITY_STATUSES)[number];
export type LifecyclePhase = (typeof LIFECYCLE_PHASES)[number];
export type FrameLifecycleLabel = (typeof FRAME_LIFECYCLE_LABELS)[number];
export type FrameConfidenceLevel = (typeof FRAME_CONFIDENCE_LEVELS)[number];
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];
export type ClaimRelationshipType = (typeof CLAIM_RELATIONSHIP_TYPES)[number];
export type ClauseType = (typeof CLAUSE_TYPES)[number];
export type ClauseStatus = (typeof CLAUSE_STATUSES)[number];
export type ProblemVerdict = (typeof PROBLEM_VERDICTS)[number];
export type NodeVerdict = (typeof NODE_VERDICTS)[number];
export type ObstructionKind = (typeof OBSTRUCTION_KINDS)[number];
export type ObstructionSeverity = (typeof OBSTRUCTION_SEVERITIES)[number];
export type ReductionDirection = (typeof REDUCTION_DIRECTIONS)[number];
export type FormalModelType = (typeof FORMAL_MODEL_TYPES)[number];
export type FormalModelStatus = (typeof FORMAL_MODEL_STATUSES)[number];
export type FrontierStatus = (typeof FRONTIER_STATUSES)[number];
export type StrategyType = (typeof STRATEGY_TYPES)[number];
export type BreakthroughOperator = (typeof BREAKTHROUGH_OPERATORS)[number];
export type DecompositionRule = (typeof DECOMPOSITION_RULES)[number];
export type AnyOperator = (typeof ANY_OPERATORS)[number];
export type StructuralOperator = (typeof STRUCTURAL_OPERATORS)[number];
export type GenerativeOperator = (typeof GENERATIVE_OPERATORS)[number];
export type SLayer = (typeof S_LAYERS)[number];
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];
export type ClassificationLabel = (typeof CLASSIFICATION_LABELS)[number];
export type MbcCondition = (typeof MBC_CONDITIONS)[number];
export type NqCode = (typeof NQ_CODES)[number];
export type TrialOutcome = (typeof TRIAL_OUTCOMES)[number];
export type FailureModeCode = (typeof FAILURE_MODE_CODES)[number];
export type FaultType = (typeof FAULT_TYPES)[number];
export type HaltReason = (typeof HALT_REASONS)[number];
export type NoveltyCode = (typeof NOVELTY_CODES)[number];
export type InsightType = (typeof INSIGHT_TYPES)[number];
export type InsightScope = (typeof INSIGHT_SCOPES)[number];
export type ArtifactType = (typeof ARTIFACT_TYPES)[number];
export type ToolClass = (typeof TOOL_CLASSES)[number];
export type GateCode = (typeof GATE_CODES)[number];
export type FormalizationLevel = (typeof FORMALIZATION_LEVELS)[number];
export type TerminationReason = (typeof TERMINATION_REASONS)[number];
export type CompositionPattern = (typeof COMPOSITION_PATTERNS)[number];
export type Rank = (typeof RANKS)[number];
export type FactKind = (typeof FACT_KINDS)[number];
export type PeerReviewStatus = (typeof PEER_REVIEW_STATUSES)[number];
export type WatchTriggerKind = (typeof WATCH_TRIGGER_KINDS)[number];
export type WatchEffect = (typeof WATCH_EFFECTS)[number];
export type WatchStatus = (typeof WATCH_STATUSES)[number];

export interface ClaimState {
  qualityStatus: QualityStatus;
  lifecyclePhase: LifecyclePhase;
}

// VRF requires evidence of strength ≥ medium (frame-vocabulary §2). That band is
// E:PRF (strongest), E:CMP/E:ENM (strong), E:REF (medium-strong), and E:DRV/E:WIT
// (medium). E:RCL/E:HEU/E:AUT (weak), E:CTR, E:NIL and E:COD do not qualify.
const MEDIUM_OR_STRONG_EVIDENCE = new Set<EvidenceType>(["E:PRF", "E:CMP", "E:ENM", "E:REF", "E:DRV", "E:WIT"]);
const STRONG_OR_DERIVED_EVIDENCE = new Set<EvidenceType>(["E:PRF", "E:CMP", "E:ENM", "E:DRV"]);
const DAG_EDGE_TYPES = new Set<ClaimRelationshipType>(["implies", "depends_on"]);
const DEFAULT_VERDICT_CRITICAL_TYPES = new Set<ClauseType>(["CL:UNV", "CL:EXT", "CL:POST"]);
const WEAK_MONITOR_EVIDENCE = new Set<EvidenceType>(["E:HEU", "E:NIL"]);

export function isLegalClaimState({ qualityStatus, lifecyclePhase }: ClaimState): boolean {
  if (qualityStatus === "UNK") return lifecyclePhase === "ACT";
  if (qualityStatus === "OPN") return lifecyclePhase === "ACT" || lifecyclePhase === "SUP";
  if (qualityStatus === "RFT") return lifecyclePhase === "SUP";
  return true;
}

export function frameLifecycleLabel(state: ClaimState, usedAsPremise = false): FrameLifecycleLabel {
  if (state.qualityStatus === "RFT") return "refuted";
  if (state.lifecyclePhase === "SUP") return "superseded";
  if (state.qualityStatus === "VRF") return "proven";
  if (state.qualityStatus === "CNJ" || usedAsPremise) return "assumed";
  return "asserted";
}

/**
 * The per-claim confidence band, derived from the quality status alone.
 *
 * ADR-0035: the band is bounded by what the WRITE GATE guarantees about the
 * status, never by the status's name. Only VRF (qualifying evidence and a
 * passing verification record) and DRV (derivation evidence) are admitted
 * through an evidence gate (C2). RCL, ASR and CNJ name a kind of basis — a
 * source, an asserter, a heuristic — that no gate checks, so they share the
 * lowest band that still says "something was offered". The inherited mapping
 * put RCL/ASR at `high`, above DRV: a claim with no evidence at all read as more
 * confident than one carrying a derivation, which is confidence-as-evidence in
 * the one field labelled confidence.
 *
 * `high` is deliberately reached by no status. Earning it would need something
 * the status does not record (strength, independent methods); until that is
 * derived, nothing claims it.
 */
export function frameConfidenceLevel(qualityStatus: QualityStatus): FrameConfidenceLevel {
  switch (qualityStatus) {
    case "VRF":
      return "verified";
    case "DRV":
      return "moderate";
    case "RCL":
    case "ASR":
    case "CNJ":
      return "low";
    default:
      return "speculative";
  }
}

export function canonicalClaimStateFromLifecycle(label: FrameLifecycleLabel): ClaimState {
  switch (label) {
    case "proven":
      return { qualityStatus: "VRF", lifecyclePhase: "ACT" };
    case "refuted":
      return { qualityStatus: "RFT", lifecyclePhase: "SUP" };
    case "superseded":
      return { qualityStatus: "ASR", lifecyclePhase: "SUP" };
    case "assumed":
      return { qualityStatus: "CNJ", lifecyclePhase: "ACT" };
    case "asserted":
      return { qualityStatus: "ASR", lifecyclePhase: "ACT" };
  }
}

export function normalizeClaimState(input: {
  qualityStatus?: QualityStatus;
  lifecyclePhase?: LifecyclePhase;
  lifecycleStatus?: FrameLifecycleLabel;
}): ClaimState {
  if (input.qualityStatus && input.lifecyclePhase) {
    return { qualityStatus: input.qualityStatus, lifecyclePhase: input.lifecyclePhase };
  }
  if (input.lifecycleStatus) return canonicalClaimStateFromLifecycle(input.lifecycleStatus);
  return {
    qualityStatus: input.qualityStatus ?? "ASR",
    lifecyclePhase: input.lifecyclePhase ?? "ACT",
  };
}

export function claimStateErrors(state: ClaimState): string[] {
  return isLegalClaimState(state)
    ? []
    : [`illegal FRAME claim state ${state.qualityStatus}x${state.lifecyclePhase}`];
}

/**
 * The explicit claim transition relation T:(State, Event) → State′ — the v1
 * behavioral contract (docs/adr/0003-claim-transition-matrix.md). It constrains
 * exactly two statuses beyond state legality:
 *
 *   • VRF exits only via refutation (RFT, which requires E:CTR by the evidence
 *     law) or supersession (phase → SUP): trusted knowledge falls only to
 *     counter-evidence; any other demotion is a correction, and corrections are
 *     new claims (append-only semantics).
 *   • RFT is terminal on qualityStatus, even under supersession: a refuted
 *     claim never changes status again — its correction is a new claim.
 *
 * Every other status is an open node pending a stronger spec: the ontology
 * enumerates states but declares no legal transitions (expectation/OWL), so
 * over-constraining here would be fabrication, not formalization.
 */
export const CLAIM_QUALITY_TRANSITIONS: Readonly<Record<QualityStatus, readonly QualityStatus[]>> = {
  VRF: ["VRF", "RFT"],
  RFT: ["RFT"],
  RCL: [...QUALITY_STATUSES],
  ASR: [...QUALITY_STATUSES],
  DRV: [...QUALITY_STATUSES],
  CNJ: [...QUALITY_STATUSES],
  UNK: [...QUALITY_STATUSES],
  OPN: [...QUALITY_STATUSES],
};

export function claimTransitionErrors(from: ClaimState, to: ClaimState): string[] {
  // RFT terminality wins over the supersession escape: a refuted claim's
  // correction is a new claim, never a rewrite of this one.
  if (from.qualityStatus === "RFT" && to.qualityStatus !== "RFT") {
    return [
      `illegal claim transition RFT -> ${to.qualityStatus}: RFT is terminal; corrections are new claims (append-only semantics)`,
    ];
  }
  // Supersession escape hatch: moving to the SUP phase records that this row
  // exits the active knowledge base — any status is recordable at that boundary.
  if (to.lifecyclePhase === "SUP") return [];
  if (!CLAIM_QUALITY_TRANSITIONS[from.qualityStatus].includes(to.qualityStatus)) {
    return [
      `illegal claim transition ${from.qualityStatus} -> ${to.qualityStatus}: VRF may only be refuted (E:CTR) or superseded; other demotions require supersession`,
    ];
  }
  return [];
}

/**
 * ⚠ ARCHITECTURAL CONTRACT (PALS's LAW) — VRF IS UNVERIFIED WITHOUT A VERIFICATION RECORD
 *
 * The Verification Law's evidence-grade clause (assertClaimEvidenceConsistency)
 * proves the claim HAS qualifying evidence; this clause proves someone actually
 * RAN a verification and recorded its outcome. A VRF claim therefore requires
 * ≥1 Verification row with result=true. Evidence alone never becomes trusted
 * knowledge (`Evidence → Verification → VRF`, never `Evidence → Fact`).
 */
export function assertClaimVerificationConsistency(
  claim: { qualityStatus: QualityStatus },
  verifications: Array<{ result: boolean }>,
): string[] {
  if (claim.qualityStatus !== "VRF") return [];
  return verifications.some((v) => v.result === true)
    ? []
    : ["VRF requires a passing verification record (Verification.verifies with result=true)"];
}

export function assertStableAtSessionBoundary(
  claims: Array<{ id: string; qualityStatus: QualityStatus; lifecyclePhase: LifecyclePhase }>,
): string[] {
  return claims
    .filter((claim) => claim.qualityStatus === "VRF" && claim.lifecyclePhase === "CTD")
    .map(
      (claim) =>
        `${claim.id}: transient state (${claim.qualityStatus}x${claim.lifecyclePhase}) may not cross a session boundary`,
    );
}

/**
 * The evidence types that would satisfy the C2 evidence law for `qualityStatus`.
 * Exported so the API can tell an agent which evidence to add rather than
 * leaving it to parse the prose of the rejection.
 */
export function acceptableEvidenceTypesFor(qualityStatus: QualityStatus): EvidenceType[] {
  if (qualityStatus === "VRF") return [...MEDIUM_OR_STRONG_EVIDENCE];
  if (qualityStatus === "RFT") return ["E:CTR"];
  if (qualityStatus === "DRV") return [...STRONG_OR_DERIVED_EVIDENCE];
  return [];
}

export function assertClaimEvidenceConsistency(
  claim: { qualityStatus: QualityStatus },
  evidence: Array<{ evidenceType: EvidenceType }>,
): string[] {
  const types = new Set(evidence.map((e) => e.evidenceType));
  const errs: string[] = [];
  if (claim.qualityStatus === "VRF" && !evidence.some((e) => MEDIUM_OR_STRONG_EVIDENCE.has(e.evidenceType))) {
    errs.push("VRF requires evidence of strength ≥ medium ({E:PRF,E:CMP,E:ENM,E:REF,E:DRV,E:WIT})");
  }
  if (claim.qualityStatus === "RFT" && !types.has("E:CTR")) {
    errs.push("RFT requires counter-evidence (E:CTR)");
  }
  if (claim.qualityStatus === "DRV" && !evidence.some((e) => STRONG_OR_DERIVED_EVIDENCE.has(e.evidenceType))) {
    errs.push("DRV requires derivation evidence (E:DRV) or stronger");
  }
  return errs;
}

export function assertClaimDagAcyclic(
  relationships: Array<{ fromClaimId: string; toClaimId: string; type: ClaimRelationshipType }>,
): string[] {
  const adj = new Map<string, string[]>();
  for (const rel of relationships) {
    if (!DAG_EDGE_TYPES.has(rel.type)) continue;
    const edges = adj.get(rel.fromClaimId) ?? [];
    edges.push(rel.toClaimId);
    adj.set(rel.fromClaimId, edges);
    if (!adj.has(rel.toClaimId)) adj.set(rel.toClaimId, []);
  }

  const color = new Map<string, 0 | 1 | 2>();
  const cycles: string[] = [];
  const visit = (node: string): void => {
    color.set(node, 1);
    for (const next of adj.get(node) ?? []) {
      const c = color.get(next) ?? 0;
      if (c === 1) cycles.push(`cycle through ${node} -> ${next}`);
      if (c === 0) visit(next);
    }
    color.set(node, 2);
  };
  for (const node of adj.keys()) {
    if ((color.get(node) ?? 0) === 0) visit(node);
  }
  return cycles;
}

export function frameConfidenceFromClauses(
  clauses: Array<{ status: ClauseStatus; verdictCritical: boolean }>,
): { confidence: number; solInvalidated: boolean; critical: number; satisfied: number } {
  const critical = clauses.filter((c) => c.verdictCritical);
  const satisfied = critical.filter((c) => c.status === "CS:SAT").length;
  return {
    confidence: critical.length ? satisfied / critical.length : 0,
    solInvalidated: critical.some((c) => c.status === "CS:VIO"),
    critical: critical.length,
    satisfied,
  };
}

export function defaultVerdictCritical(type: ClauseType): boolean {
  return DEFAULT_VERDICT_CRITICAL_TYPES.has(type);
}

/**
 * The three "judgment" verdicts. Unlike V:SOL/V:RUV (which are derived from
 * verdict-critical clause satisfaction) these are asserted determinations about
 * a problem for which no solution object is constructed: it is impossible, it
 * exists with no construction, or it is open in the field. Clause progress does
 * not speak to them, so the clause-driven recompute must PRESERVE them rather
 * than clobber them to V:UNA. (EPCL §5.2; restores the FRAME gap where these
 * were enum-legal but non-durable.)
 */
const JUDGMENT_VERDICTS = new Set<ProblemVerdict>(["V:IMP", "V:ENC", "V:OPN"]);

export function isJudgmentVerdict(verdict: ProblemVerdict | null | undefined): boolean {
  return verdict != null && JUDGMENT_VERDICTS.has(verdict);
}

/**
 * ADR-0035: why a verdict-critical clause's CS:SAT is not backed, or `null`.
 *
 *   unbound               the clause names no claim, so its status is authored
 *   claim-missing         it names a claim that does not exist
 *   claim-invalid         the claim is refuted or superseded
 *   claim-quarantined     an unresolved contradiction holds the claim
 *   claim-not-established the claim is not VRF/DRV, or not in phase ACT
 */
export type ClauseBackingProblem =
  | "unbound"
  | "claim-missing"
  | "claim-invalid"
  | "claim-quarantined"
  | "claim-not-established";

export interface ClauseBackingClaim {
  id: string;
  qualityStatus: string;
  lifecyclePhase: string;
  lifecycleStatus?: string | null;
  quarantined?: boolean | null;
}

/** The statuses an evidence gate admits (C2) — the only ones that can back a clause. */
const ESTABLISHED_QUALITY = new Set(["VRF", "DRV"]);

export function clauseBackingProblem(
  clause: { claimId?: string | null },
  claim: ClauseBackingClaim | undefined,
): ClauseBackingProblem | null {
  if (clause.claimId == null || clause.claimId === "") return "unbound";
  if (claim === undefined) return "claim-missing";
  if (
    claim.qualityStatus === "RFT" ||
    claim.lifecyclePhase === "SUP" ||
    claim.lifecyclePhase === "VAC" ||
    claim.lifecycleStatus === "superseded" ||
    claim.lifecycleStatus === "refuted"
  ) {
    return "claim-invalid";
  }
  if (claim.quarantined === true) return "claim-quarantined";
  if (!ESTABLISHED_QUALITY.has(claim.qualityStatus) || claim.lifecyclePhase !== "ACT") return "claim-not-established";
  return null;
}

/**
 * ADR-0035: the clause statuses the verdict derivation may count.
 *
 * A clause's `status` is authored; what a verdict-critical CS:SAT asserts is that
 * the bound claim holds. So the derivation reads the claim: a satisfied critical
 * clause whose claim is not (or no longer) established counts as CS:UCK —
 * unchecked, not violated, because a claim falling back to open says nothing
 * against the clause. Every other clause passes through unchanged: CS:VIO and
 * CS:UCK can only lower a verdict, and a non-critical clause does not reach it.
 *
 * Pure, and the single definition the write gate, the recompute and the direct
 * PATCH path share.
 */
export function bindClausesToClaims<C extends { id?: string; status: ClauseStatus; verdictCritical: boolean; claimId?: string | null }>(
  clauses: readonly C[],
  claims: readonly ClauseBackingClaim[],
): { clauses: C[]; unbacked: Array<{ clauseId: string; reason: ClauseBackingProblem }> } {
  const byId = new Map(claims.map((c) => [c.id, c]));
  const unbacked: Array<{ clauseId: string; reason: ClauseBackingProblem }> = [];
  const bound = clauses.map((clause) => {
    if (clause.status !== "CS:SAT" || !clause.verdictCritical) return clause;
    const reason = clauseBackingProblem(clause, clause.claimId ? byId.get(clause.claimId) : undefined);
    if (reason === null) return clause;
    unbacked.push({ clauseId: String(clause.id ?? ""), reason });
    return { ...clause, status: "CS:UCK" as ClauseStatus };
  });
  return { clauses: bound, unbacked };
}

/**
 * ADR-0035: can this gate record carry a V:SOL verdict?
 *
 * frame-method §3.1 makes GT-3 the verification that gates V:SOL, and the vision
 * says a verifier without a canary battery is itself an open claim. A GT-3 row
 * is free text; on its own it records that someone SAID they verified. It
 * qualifies only when it names a trial of the same problem whose battery passes
 * in both directions — the run that did the verifying, checked to accept a
 * known-good input and reject a known-bad one. The sweep's own GT-3 rows (one
 * per demotion) name no trial and so can never carry a solution, which is right:
 * demoting a claim is not verifying one. The trial's outcome is not inspected.
 */
export function isSolutionGate(
  gate: { gate: string; problemId: string; trialId?: string | null },
  trial: { id: string; problemId: string; canaries?: unknown } | undefined,
): boolean {
  if (gate.gate !== "GT-3" || gate.trialId == null) return false;
  if (trial === undefined || trial.id !== gate.trialId || trial.problemId !== gate.problemId) return false;
  return canaryBatteryStatus(trial.canaries) === "complete";
}

export function deriveProblemVerdictFromClauses(
  clauses: Array<{ status: ClauseStatus; verdictCritical: boolean }>,
  currentVerdict?: ProblemVerdict | null,
  // frame-method §3.1: "GT-3 verification (for V:SOL)" — a V:SOL verdict is
  // unreachable without an auditable GT-3 gate record. Defaults to false so the
  // gate fails closed; callers must prove the gate fired. ADR-0035: callers pass
  // `isSolutionGate` over the problem's gate records, not mere GT-3 presence.
  gt3Present = false,
  // ADR-0035: how many CS:SAT clauses `bindClausesToClaims` demoted to CS:UCK.
  // Reported in the basis so a verdict that fell for that reason says so.
  unbackedCount = 0,
): {
  problemVerdict: ProblemVerdict;
  verdictConfidence: number;
  verdictBasis: string;
  solInvalidated: boolean;
  critical: number;
  satisfied: number;
} {
  const confidence = frameConfidenceFromClauses(clauses);
  const clausesComplete = confidence.critical > 0 && !confidence.solInvalidated && confidence.confidence === 1;
  const fullSolution = clausesComplete && gt3Present;

  let problemVerdict: ProblemVerdict;
  let verdictBasis: string;
  if (clausesComplete && !gt3Present && !isJudgmentVerdict(currentVerdict)) {
    // All verdict-critical clauses hold but the verification gate never fired:
    // the strongest lawful verdict is V:RUV until a GT-3 GateRecord exists.
    problemVerdict = "V:RUV";
    verdictBasis =
      `clauses:${confidence.satisfied}/${confidence.critical} critical satisfied; ` +
      "V:SOL requires a GT-3 gate record naming a trial whose canary battery passes in both directions " +
      "(frame-method §3.1; ADR-0035)";
    return {
      problemVerdict,
      verdictConfidence: confidence.confidence,
      verdictBasis: withUnbackedNote(verdictBasis, unbackedCount),
      solInvalidated: confidence.solInvalidated,
      critical: confidence.critical,
      satisfied: confidence.satisfied,
    };
  }
  if (fullSolution) {
    // A complete, non-invalidated verified solution is the strongest possible
    // evidence and dominates any asserted judgment verdict.
    problemVerdict = "V:SOL";
    verdictBasis = `clauses:${confidence.satisfied}/${confidence.critical} critical satisfied`;
  } else if (isJudgmentVerdict(currentVerdict)) {
    // Clauses do not refute impossibility / existence-no-construction / openness.
    problemVerdict = currentVerdict as ProblemVerdict;
    verdictBasis =
      `preserved ${currentVerdict} (judgment verdict; ` +
      `clauses:${confidence.satisfied}/${confidence.critical} do not refute it)`;
  } else if (confidence.solInvalidated) {
    problemVerdict = "V:UNA";
    verdictBasis = `clauses:${confidence.satisfied}/${confidence.critical} critical satisfied; CS:VIO invalidates V:SOL`;
  } else if (confidence.critical > 0) {
    problemVerdict = "V:RUV";
    verdictBasis = `clauses:${confidence.satisfied}/${confidence.critical} critical satisfied`;
  } else {
    problemVerdict = "V:UNA";
    verdictBasis = `clauses:${confidence.satisfied}/${confidence.critical} critical satisfied`;
  }

  return {
    problemVerdict,
    verdictConfidence: confidence.confidence,
    verdictBasis: withUnbackedNote(verdictBasis, unbackedCount),
    solInvalidated: confidence.solInvalidated,
    critical: confidence.critical,
    satisfied: confidence.satisfied,
  };
}

/** ADR-0035: name the satisfied clauses the derivation did not count, and why. */
function withUnbackedNote(basis: string, unbackedCount: number): string {
  if (unbackedCount <= 0) return basis;
  const noun = unbackedCount === 1 ? "clause" : "clauses";
  return `${basis}; ${unbackedCount} CS:SAT ${noun} not backed by an established claim (counted as CS:UCK, ADR-0035)`;
}

/** A cited impossibility theorem's provenance fields (EPCL §7.1 / RULE V-3). */
export interface ImpossibilityProvenance {
  /** ≥1 work is linked to the problem as the impossibility source. */
  citedWork: boolean;
  /** the cited work names its authors (not "folklore"; EPCL E-4). */
  authors?: boolean;
  /** the cited work states a publication year (EPCL E-4). */
  year?: boolean;
  /** a formal statement of the impossibility is recorded (EPCL P-1). */
  statement?: boolean;
}

/** Existence-proof coverage for a V:ENC upgrade (EPCL RULE V-9 / VU-2). */
export interface ExistenceCoverage {
  /** a Proved existence proof (FormalModel or Work) is linked to the problem. */
  proofPresent: boolean;
  /** the proof's stated parameter range (EPCL §7.1 parameter_range). */
  proofParameterRange?: string | null;
  /** the problem's own parameter range, to compare against. */
  problemParameterRange?: string | null;
  /**
   * explicit, auditable assertion that the proof's range SUBSUMES the problem's.
   * Required because keyword presence is not entailment (EPCL AX-7 / VU-2b).
   */
  coversParameterRange?: boolean | null;
  /** the proof is verified or independently confirmable (EPCL VU-2c). */
  proofVerified?: boolean | null;
}

export interface ProblemVerdictInput {
  problemVerdict?: ProblemVerdict | null;
  verdictConfidence?: number | string | null;
  solInvalidated?: boolean;
  /** V:SOL gate (frame-method §3.1): an auditable GT-3 gate record exists. */
  gt3Present?: boolean;
  /** V:OPN gate (EPCL RULE V-7): number of references establishing openness. */
  openReferenceCount?: number;
  /** V:IMP gate (EPCL RULE V-3 / P-1). */
  impossibilityProvenance?: ImpossibilityProvenance | null;
  /** V:ENC gate (EPCL RULE V-9 / VU-2). */
  existenceCoverage?: ExistenceCoverage | null;
}

const nonEmpty = (s: string | null | undefined): boolean => typeof s === "string" && s.trim().length > 0;

/**
 * ⚠ ARCHITECTURAL CONTRACT (PALS's LAW) — JUDGMENT VERDICTS ARE UNVERIFIED BY DEFAULT
 *
 * V:IMP/V:ENC/V:OPN assert strong determinations (impossible / exists-no-
 * construction / open-in-field) that carry NO evidence intrinsically. Storing
 * one unvalidated is an architectural omission, not a downstream bug. This gate
 * restores the EPCL entailment requirements (AX-7, RULE V-3/V-7/V-9, §5.4) that
 * the FRAME vocabulary dropped. Coverage subsumption is required as an EXPLICIT,
 * auditable assertion — never inferred from keyword presence.
 */
export function problemVerdictErrors(input: ProblemVerdictInput): string[] {
  const errors: string[] = [];
  switch (input.problemVerdict) {
    case "V:SOL": {
      const confidence = input.verdictConfidence == null ? 0 : Number(input.verdictConfidence);
      if (confidence !== 1) errors.push("V:SOL requires verdictConfidence 1.0");
      if (input.solInvalidated) errors.push("V:SOL is invalid when any verdict-critical clause is CS:VIO");
      if (input.gt3Present !== true) {
        errors.push(
          "V:SOL requires a GT-3 gate record naming a trial of this problem whose canary battery passes in both "
            + "directions (frame-method §3.1: verification gates the solution verdict; ADR-0035)",
        );
      }
      return errors;
    }
    case "V:OPN": {
      if (!(input.openReferenceCount && input.openReferenceCount >= 1)) {
        errors.push("V:OPN requires ≥1 reference establishing the problem is open (EPCL RULE V-7)");
      }
      return errors;
    }
    case "V:IMP": {
      const p = input.impossibilityProvenance;
      if (!p?.citedWork) {
        errors.push("V:IMP requires a cited impossibility theorem (EPCL RULE V-3/P-1)");
        return errors;
      }
      if (!p.authors) errors.push("V:IMP provenance requires authors (EPCL E-4)");
      if (!p.year) errors.push("V:IMP provenance requires a year (EPCL E-4)");
      if (!p.statement) errors.push("V:IMP provenance requires a formal statement (EPCL P-1)");
      return errors;
    }
    case "V:ENC": {
      const c = input.existenceCoverage;
      if (!c?.proofPresent) {
        errors.push("V:ENC requires a cited existence proof (EPCL RULE V-9)");
        return errors;
      }
      if (!nonEmpty(c.proofParameterRange)) {
        errors.push("V:ENC requires the existence proof's parameterRange (EPCL §7.1)");
      }
      if (!nonEmpty(c.problemParameterRange)) {
        errors.push("V:ENC requires the problem's parameterRange to compare against (EPCL RULE V-9)");
      }
      if (c.coversParameterRange !== true) {
        errors.push(
          "V:ENC requires an explicit coversParameterRange assertion — keyword presence is not entailment (EPCL AX-7/VU-2)",
        );
      }
      if (c.proofVerified !== true) {
        errors.push("V:ENC requires the existence proof to be verified or independently confirmable (EPCL VU-2c)");
      }
      return errors;
    }
    default:
      // V:RUV and V:UNA are always valid (EPCL RULE V-6).
      return errors;
  }
}

export interface FrontierEntry {
  strategy: string;
  status: FrontierStatus;
  basis: string[];
  priority: number | null;
  note: string;
}

export function deriveFrontier(input: {
  obstructions: Array<{ id: string; severity: ObstructionSeverity; blocks: string[]; defeats?: string[] }>;
  constructions: Array<{ id: string; name?: string | null }>;
  /**
   * ADR-0030: `trials.discharges` is a STRICT FK to `directions(directionId)`
   * (ADR RI-4), but this frontier is keyed by CONSTRUCTION id. Passing the
   * directions closes that gap — a trial reaches its construction through the
   * direction it discharged. Omitting them keeps the legacy behaviour, where
   * the two only met when an author gave a direction its construction's id.
   */
  directions?: Array<{ directionId: string; constructionId?: string | null }>;
  trials?: Array<{ id: string; outcome: string; discharges?: string | null; failureModeCode?: string | null }>;
}): FrontierEntry[] {
  const frontier = new Map<string, FrontierEntry>();
  const ensure = (id: string, note = ""): FrontierEntry => {
    let entry = frontier.get(id);
    if (!entry) {
      entry = { strategy: id, status: "FR:UNT", basis: [], priority: null, note };
      frontier.set(id, entry);
    }
    return entry;
  };

  for (const construction of input.constructions) ensure(construction.id, construction.name ?? "");

  // ADR-0008 grounded triage (RE-CRT §4.9, Dung/Caminada grounded labelling):
  // only VALIDATED bypasses defeat; a defeated barrier stops blocking and
  // instead marks its targets reinstatement candidates (FR:RTY). Reinstatement
  // is UNIVERSAL — any undefeated barrier on the target governs instead — and
  // order-independent: FR:RTY is only ever written over FR:UNT/FR:RTY.
  const defeatersByBarrier = new Map<string, string[]>();
  for (const o of input.obstructions) {
    if (o.severity !== "Bypass") continue;
    for (const barrierId of o.defeats ?? []) {
      const list = defeatersByBarrier.get(barrierId) ?? [];
      list.push(o.id);
      defeatersByBarrier.set(barrierId, list);
    }
  }

  for (const obstruction of input.obstructions) {
    // Bypass kinds never block; their edge is `defeats`, not `blocks`.
    if (obstruction.severity === "Bypass" || obstruction.severity === "OpenBypass") continue;
    const defeaters = defeatersByBarrier.get(obstruction.id) ?? [];
    for (const constructionId of obstruction.blocks) {
      const entry = ensure(constructionId);
      entry.basis.push(obstruction.id);
      if (defeaters.length > 0) {
        for (const bypassId of defeaters) {
          if (!entry.basis.includes(bypassId)) entry.basis.push(bypassId);
        }
        if (entry.status === "FR:UNT" || entry.status === "FR:RTY") entry.status = "FR:RTY";
      } else {
        const next: FrontierStatus = obstruction.severity === "Blocking" ? "FR:DED" : "FR:BLK";
        if (entry.status !== "FR:DED") entry.status = next;
      }
    }
  }

  // ADR-0030: trial → direction → construction. A trial names a DIRECTION; the
  // direction names the construction it attacks. The direct id match is kept as
  // a fallback for instances (the H(668) fixture included) authored before the
  // link existed, where a direction carries its construction's id verbatim.
  const constructionByDirection = new Map<string, string>();
  for (const direction of input.directions ?? []) {
    if (direction.constructionId) constructionByDirection.set(direction.directionId, direction.constructionId);
  }

  for (const trial of input.trials ?? []) {
    if (!trial.discharges) continue;
    const constructionId = constructionByDirection.get(trial.discharges) ?? trial.discharges;
    const entry = frontier.get(constructionId);
    if (!entry) continue;
    entry.basis.push(trial.id);
    const next = trialToFrontierStatus(trial.outcome, trial.failureModeCode);
    // `null` moves nothing, but the trial still joins the basis: the path is
    // preserved even where it changed no conclusion.
    if (next === null) continue;
    // FR:SOL is absorbing and dominates FR:DED. TO:SOL requires EPCL V:SOL on
    // every targeted clause (RULE TO-1) while TO:EXC only claims the strategy
    // inapplicable — a constructed, verified solution is the counterexample to
    // its own exclusion. Both ids stay in `basis`, so a reviewer sees the
    // disagreement instead of inheriting the winner (FRAME-VISION: "a
    // contradiction held silently is a bug in the method").
    if (entry.status === "FR:SOL") continue;
    if (next === "FR:SOL" || next === "FR:DED") entry.status = next;
    else if (entry.status !== "FR:DED") entry.status = next;
  }

  return [...frontier.values()];
}

export interface DirectionFrontierEntry {
  directionId: string;
  /** Derived from the trials that discharged this direction. The authority. */
  status: FrontierStatus;
  /** The `directions.status` column, reported for comparison — never trusted. */
  storedStatus: FrontierStatus;
  /** True when the two disagree. The divergence IS the finding, so it is named. */
  drift: boolean;
  basis: string[];
  label: string;
}

/**
 * How executed trials move the DIRECTION frontier (ADR-0030).
 *
 * `directions.status` is an authored column that only the watch-delta path ever
 * moves, so it shadows a value the records already imply — the ungated mirror
 * layer FRAME-VISION forbids ("If a lightweight layer must exist, its entries
 * are views of gated claims, derived and disposable — never claims themselves").
 * This derivation is the authority. The stored column is reported beside it and
 * any disagreement is flagged rather than silently resolved, which is the same
 * treatment FRAME gives an agent's hand-written frontier: when they match that
 * is evidence the record is sound; when they diverge, the divergence is the
 * finding.
 *
 * A direction no trial has touched keeps its authored status: a plan-time guess
 * is the only information available, and overwriting it with FR:UNT would claim
 * knowledge the ledger does not have.
 */
export function deriveDirectionFrontier(input: {
  directions: Array<{ directionId: string; status: FrontierStatus; label?: string | null }>;
  trials?: Array<{ id: string; outcome: string; discharges?: string | null; failureModeCode?: string | null }>;
}): DirectionFrontierEntry[] {
  const entries = new Map<string, DirectionFrontierEntry>();
  for (const direction of input.directions) {
    entries.set(direction.directionId, {
      directionId: direction.directionId,
      status: direction.status,
      storedStatus: direction.status,
      drift: false,
      basis: [],
      label: direction.label ?? "",
    });
  }

  // Most-decisive wins, so the result does not depend on trial arrival order.
  const moved = new Set<string>();
  for (const trial of input.trials ?? []) {
    if (!trial.discharges) continue;
    const entry = entries.get(trial.discharges);
    if (!entry) continue;
    // The trial joins the basis whatever it implies: the path is preserved even
    // where it moved nothing.
    entry.basis.push(trial.id);
    const next = trialToFrontierStatus(trial.outcome, trial.failureModeCode);
    if (next === null) continue;
    // The FIRST real outcome always displaces the authored guess, however
    // decisive that guess claimed to be — evidence outranks a plan-time label.
    // After that, decisiveness decides.
    if (!moved.has(entry.directionId) || FRONTIER_DECISIVENESS[next] >= FRONTIER_DECISIVENESS[entry.status]) {
      entry.status = next;
    }
    moved.add(entry.directionId);
  }

  for (const entry of entries.values()) entry.drift = entry.status !== entry.storedStatus;
  return [...entries.values()];
}

/**
 * The pursue order inverted into a decisiveness order (TRAIL §10.2 priorityRank
 * runs the other way: FR:PRM=1 is pursued first). FR:SOL is the most decisive —
 * a direction whose trial constructed and verified a solution is settled.
 */
const FRONTIER_DECISIVENESS: Readonly<Record<FrontierStatus, number>> = {
  "FR:UNT": 0,
  "FR:VIA": 1,
  "FR:RTY": 2,
  "FR:PRM": 3,
  "FR:BLK": 4,
  "FR:DED": 5,
  "FR:SOL": 6,
};

/**
 * ADR-0008 write-time invariants (the RE-CRT type↔β invariant and v6.1
 * bipartite-defeat law, minus the cross-row target check the caller performs
 * with a lookup): a SHACL-invalid obstruction can never be stored.
 */
/** ADR-0011 (VISION v2 "Evidence has strength"): the four admissible tiers. */
export const EVIDENCE_STRENGTHS = ["witnessed", "checked", "measured", "cited"] as const;
export type EvidenceStrength = (typeof EVIDENCE_STRENGTHS)[number];

// Default tier by evidence type. Nothing defaults to `measured` — an
// environment binding must be authored, never assumed. E:HEU/E:NIL carry no
// admissible strength (heuristics prioritize investigation; they do not prove).
const STRENGTH_BY_EVIDENCE_TYPE: Readonly<Record<string, EvidenceStrength | null>> = {
  "E:PRF": "witnessed",
  "E:DRV": "witnessed",
  "E:WIT": "witnessed",
  "E:CTR": "witnessed",
  "E:CMP": "checked",
  "E:ENM": "checked",
  "E:COD": "checked",
  "E:REF": "cited",
  "E:RCL": "cited",
  // ADR-0035: "authority without proof" (vocabulary §2, strength weak) is a
  // citation of someone's say-so. ADR-0011 filed it under `checked`, a tier that
  // means a machine reran it — the same rank as E:CMP.
  "E:AUT": "cited",
  "E:HEU": null,
  "E:NIL": null,
};

export function deriveEvidenceStrength(evidenceType: string): EvidenceStrength | null {
  return STRENGTH_BY_EVIDENCE_TYPE[evidenceType] ?? null;
}

/**
 * ADR-0011 evidence strength, as an order.
 *
 * Shared by the WRITE gate (`enforceMinStrength`) and the READ derivation
 * (`deriveConformance`). Two copies of this ladder would eventually disagree,
 * and a detector that disagrees with its gate is worse than no detector: it
 * either cries wolf on legal rows or blesses illegal ones. A7's parity guard
 * exists to keep that from happening silently; sharing the predicate is how it
 * is prevented in the first place.
 */
export const EVIDENCE_STRENGTH_RANK: Readonly<Record<string, number>> = {
  witnessed: 4,
  checked: 3,
  measured: 2,
  cited: 1,
};

/** Evidence that can hold a claim up: supporting, and not voided. */
export function isAdmissibleSupport(row: {
  supports?: boolean | null;
  lifecycle?: string | null;
}): boolean {
  return row.supports === true && row.lifecycle !== "voided";
}

/**
 * The rank of the best ADMISSIBLE supporting evidence, or 0 when there is none.
 * A voided row and a contradicting row prop nothing up.
 */
export function bestSupportingStrength(
  evidence: Array<{ strength?: string | null; lifecycle?: string | null; supports?: boolean | null }>,
): number {
  return Math.max(
    0,
    ...evidence
      .filter((row) => isAdmissibleSupport(row) && row.strength != null)
      .map((row) => EVIDENCE_STRENGTH_RANK[String(row.strength)] ?? 0),
  );
}

/**
 * ADR-0035: an authored strength may not exceed the tier its evidence type
 * supports.
 *
 * Strength is a property of HOW the evidence was obtained, and the type is the
 * only part of the row that says how. Without this cap the tier was whatever the
 * author typed: a citation recorded as `checked` raised the claim's strength,
 * and every floor downstream, with nothing on the row to show it. Lowering is
 * always allowed (`measured` E:CMP binds a computation to its host). A type with
 * no tier (E:HEU, E:NIL) carries no admissible strength at all.
 */
export function evidenceStrengthCapErrors(evidenceType: string, strength: string | null | undefined): string[] {
  if (strength == null) return [];
  const tier = deriveEvidenceStrength(evidenceType);
  if (tier === null) {
    return [`${evidenceType} carries no admissible strength; '${strength}' cannot be recorded on it`];
  }
  if ((EVIDENCE_STRENGTH_RANK[strength] ?? 0) > EVIDENCE_STRENGTH_RANK[tier]) {
    return [`strength '${strength}' exceeds what ${evidenceType} supports (at most '${tier}')`];
  }
  return [];
}

/** ADR-0035: the strengths an evidence type may carry — its own tier and every weaker one. */
export function allowedStrengthsFor(evidenceType: string): EvidenceStrength[] {
  const tier = deriveEvidenceStrength(evidenceType);
  if (tier === null) return [];
  return EVIDENCE_STRENGTHS.filter((s) => EVIDENCE_STRENGTH_RANK[s] <= EVIDENCE_STRENGTH_RANK[tier]);
}

/** ADR-0011: does this claim's support meet the floor it declares? */
export function meetsMinStrength(
  evidence: Array<{ strength?: string | null; lifecycle?: string | null; supports?: boolean | null }>,
  minStrength: string | null | undefined,
): boolean {
  if (minStrength == null || minStrength === "") return true;
  return bestSupportingStrength(evidence) >= (EVIDENCE_STRENGTH_RANK[minStrength] ?? 0);
}

/**
 * ADR-0014: the members that are quarantined by an unresolved conflict and
 * therefore cannot serve as premises.
 */
export function quarantinedMembers(
  members: readonly string[],
  claims: readonly { id: string; quarantined?: boolean | null }[],
): string[] {
  const quarantined = new Set(claims.filter((c) => c.quarantined === true).map((c) => c.id));
  return members.filter((m) => quarantined.has(m));
}

/**
 * ADR-0021 / VISION v2 (use forces disposition): the members the ACTING session
 * has not accepted. Disposition is session-relative by definition — an
 * acceptance recorded in another session says nothing about this one, and
 * treating it as global would restore exactly the hole ADR-0021 closed.
 */
export function undisposedMembers(
  members: readonly string[],
  frameSessionId: string | null | undefined,
  assessments: readonly { frameSessionId: string; claimId: string; disposition: string }[],
): string[] {
  if (frameSessionId == null || String(frameSessionId).length === 0) return [...members];
  const accepted = new Set(
    assessments
      .filter((a) => a.frameSessionId === frameSessionId && a.disposition === "accepted")
      .map((a) => a.claimId),
  );
  return members.filter((m) => !accepted.has(m));
}

/**
 * ADR-0011 falsifier admission gate (syntactic half; vacuity in general is
 * undecidable and stays a lint + contest target). Refuses a falsifier that
 * merely restates the claim: normalized equality, or either text containing
 * the other wholesale.
 */
export function falsifierErrors(statement: string, falsifier: string | null | undefined): string[] {
  if (falsifier == null) return [];
  const norm = (t: string) => t.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
  const s = norm(statement);
  const f = norm(falsifier);
  if (f.length === 0) return ["falsifier must not be empty when provided"];
  // Containment only counts when the contained text is a meaningful chunk —
  // a two-word statement is a substring of almost any honest falsifier.
  const MEANINGFUL = 12;
  const contained =
    (s.length >= MEANINGFUL && f.includes(s)) || (f.length >= MEANINGFUL && s.includes(f));
  if (f === s || contained) {
    return [
      "falsifier must describe what would show the claim false — not restate the claim (VISION v2: a falsifier that restates the claim is vacuous by construction)",
    ];
  }
  return [];
}

export function obstructionTriageErrors(o: {
  severity: ObstructionSeverity;
  blockingStrength?: number | string | null;
  blocks?: unknown;
  defeats?: unknown;
}): string[] {
  const errors: string[] = [];
  const isBypassKind = o.severity === "Bypass" || o.severity === "OpenBypass";
  const beta = o.blockingStrength == null ? null : Number(o.blockingStrength);
  if (beta !== null) {
    if (o.severity === "Blocking" && beta !== 1) {
      errors.push("a Blocking obstruction (barrier) must have blockingStrength β = 1");
    }
    if (o.severity === "Partial" && !(beta > 0 && beta < 1)) {
      errors.push("a Partial obstruction (conditional barrier) must have blockingStrength β strictly in (0,1)");
    }
    if (o.severity === "Bypass" && beta !== 0) {
      errors.push("a Bypass (validated) must have blockingStrength β = 0");
    }
  }
  const defeats = Array.isArray(o.defeats) ? o.defeats : [];
  if (defeats.length > 0 && !isBypassKind) {
    errors.push("only Bypass/OpenBypass obstructions may carry defeats — barriers are attacked, they do not attack");
  }
  const blocks = Array.isArray(o.blocks) ? o.blocks : [];
  if (blocks.length > 0 && isBypassKind) {
    errors.push("Bypass/OpenBypass obstructions never block — record the attack with defeats, not blocks");
  }
  return errors;
}

/**
 * ADR-0014: mechanical contradiction candidates — claims sharing a subject
 * key (subject + predicate, both authored) whose objects differ. Detection
 * cannot be complete (contradiction is undecidable in general); this is the
 * decidable slice, run at admission-adjacent points: merge and sweep.
 */
export function findPotentialConflicts(
  claims: Array<{ id: string; subject?: string | null; predicate?: string | null; object?: string | null }>,
  alreadyLinked: Array<[string, string]> = [],
): Array<{ claimIds: [string, string]; subject: string; predicate: string }> {
  const linked = new Set(alreadyLinked.map(([a, b]) => [a, b].sort().join("|")));
  const byKey = new Map<string, Array<{ id: string; object: string }>>();
  for (const claim of claims) {
    if (claim.subject == null || claim.predicate == null) continue;
    const key = `${claim.subject}\u0000${claim.predicate}`;
    const list = byKey.get(key) ?? [];
    list.push({ id: claim.id, object: String(claim.object ?? "") });
    byKey.set(key, list);
  }
  const conflicts: Array<{ claimIds: [string, string]; subject: string; predicate: string }> = [];
  for (const [key, list] of byKey) {
    const [subject, predicate] = key.split("\u0000");
    for (let i = 0; i < list.length; i++) {
      for (let k = i + 1; k < list.length; k++) {
        if (list[i].object === list[k].object) continue;
        const pair = [list[i].id, list[k].id].sort().join("|");
        if (linked.has(pair)) continue;
        conflicts.push({ claimIds: [list[i].id, list[k].id], subject: subject!, predicate: predicate! });
      }
    }
  }
  return conflicts;
}

/**
 * How ONE executed trial moves the frontier of the direction it discharged.
 *
 * `null` means "this outcome moves nothing" — a distinct fact from FR:UNT
 * ("never attempted"), and keeping them distinct is the point of ADR-0030. The
 * previous fallthrough returned FR:UNT for every outcome it had no case for, so
 * a solved trial and an unattempted direction were indistinguishable in the
 * read model: the ledger reported a history that never happened.
 *
 * Every member of TRIAL_OUTCOMES now has an explicit case. Adding a seventh
 * outcome without one is a decision the author has to make, not a default they
 * inherit silently.
 */
export function trialToFrontierStatus(outcome: string, failureModeCode?: string | null): FrontierStatus | null {
  // Solved first: a trial that constructed and verified a solution (TRAIL RULE
  // TO-1 — every targeted clause at CS:SAT) is decisive, and must not be
  // re-read as blocked or expensive because it also recorded a failure mode.
  if (outcome === "TO:SOL") return "FR:SOL";
  if (outcome === "TO:EXC") return "FR:DED";
  if (failureModeCode === "FM:SUN" || failureModeCode === "FM:SIN") return "FR:DED";
  if (failureModeCode === "FM:KNG" || failureModeCode === "FM:PRE") return "FR:BLK";
  if (failureModeCode === "FM:CPX") return "FR:VIA";
  if (failureModeCode === "FM:EXE" || failureModeCode === "FM:EXI") return "FR:RTY";
  if (outcome === "TO:PAR") return "FR:PRM";
  if (outcome === "TO:FAL") return "FR:RTY";
  // TRAIL RULE TO-5: "TO:DEF preserves the strategy as VIABLE on the frontier".
  // Spec-mandated, and silently violated while it fell through to FR:UNT.
  if (outcome === "TO:DEF") return "FR:VIA";
  // TO:SUP is governed by the trial that superseded it; it moves nothing of its
  // own. Unknown codes move nothing either — an unrecognised outcome must never
  // be laundered into a confident "untried".
  return null;
}

export function trialHistoryErrors(trial: {
  outcome: TrialOutcome;
  failureMode?: unknown;
  insights?: unknown[];
}): string[] {
  const errors: string[] = [];
  if (trial.outcome === "TO:FAL" && (!Array.isArray(trial.insights) || trial.insights.length === 0)) {
    errors.push("TO:FAL requires at least one insight");
  }
  if (trial.outcome === "TO:FAL" && trial.failureMode == null) {
    errors.push("TO:FAL requires a failureMode");
  }
  return errors;
}

/**
 * ADR-0004 D2 — the evidence gate for artifact rows (the write-side analogue
 * of RE-CRT 6.2's EvidenceGateShape). A `verified` artifact must carry an
 * integrity anchor: a content address (`manifestRoot`) or, for inline
 * payloads, the payload plus its transport digest. A receipt certifies
 * integrity and completeness, not correctness — but a "verified" claim with
 * no checkable data behind it is an architectural omission (PALS's Law).
 */
export function artifactIntegrityErrors(artifact: {
  verified?: boolean;
  content?: unknown;
  bundlePath?: string | null;
  manifestRoot?: string | null;
  bundleDigest?: string | null;
}): string[] {
  const errors: string[] = [];
  if (artifact.content == null && !artifact.bundlePath) {
    errors.push("an artifact must carry inline content or a bundlePath");
  }
  if (artifact.verified) {
    const contentAddressed = typeof artifact.manifestRoot === "string" && artifact.manifestRoot.length > 0;
    const inlineDigested =
      artifact.content != null && typeof artifact.bundleDigest === "string" && artifact.bundleDigest.length > 0;
    if (!contentAddressed && !inlineDigested) {
      errors.push(
        "verified requires an integrity anchor: manifestRoot, or content plus bundleDigest (ADR-0004 evidence gate)",
      );
    }
  }
  return errors;
}

const STRUCTURAL_OPERATOR_SET = new Set<string>(STRUCTURAL_OPERATORS);
const GENERATIVE_OPERATOR_SET = new Set<string>(GENERATIVE_OPERATORS);

/** A single operator assignment within a BCP classification (CL:PRI/SEC/GEN). */
export interface ClassificationAssignment {
  operator?: string | null;
  status?: string | null;
  layer?: string | null;
  affirmativeCount?: number | null;
  diagnostics?: unknown[] | null;
}

/** Input to {@link breakthroughClassificationErrors} (the create-body fields). */
export interface BreakthroughClassificationInput {
  classificationLabel?: string | null;
  primary?: ClassificationAssignment | null;
  secondary?: ClassificationAssignment[] | null;
  generative?: ClassificationAssignment[] | null;
  mbcCheck?: Partial<Record<MbcCondition, boolean>> | null;
  qualifies?: boolean | null;
  nqCode?: string | null;
  disputed?: boolean | null;
  disputedAlternatives?: string[] | null;
}

/**
 * ⚠ ARCHITECTURAL CONTRACT (PALS's LAW) — BCP CLASSIFICATIONS ARE UNVERIFIED BY DEFAULT
 *
 * A breakthrough classification is an interpretive judgment about an attack, not
 * a theorem (BCP-VOCAB AX-B1: classification ≠ explanation). An LLM that emits
 * one will produce mis-assignments, vacuous "all-seven-operators" labels, and
 * GBO/SBO confusions as a statistical property of the model class. Persisting an
 * unvalidated classification is therefore an architectural omission, not a
 * downstream bug. This gate is the verification layer: it enforces the
 * operational-core gating rules of BCP-VOCAB §6.3 (CL-1/CL-4/CL-6, GO-3/GO-4,
 * AX-B5, the MBC bar, AP-B3/AP-B4/AP-B9). All assignments remain defeasible — the
 * gate checks structural validity, never the historical truth of the judgment.
 */
export function breakthroughClassificationErrors(input: BreakthroughClassificationInput): string[] {
  const errors: string[] = [];
  const label = input.classificationLabel ?? null;

  // CL:UNC is an explicit "not yet attempted" placeholder: it carries no
  // operator/MBC obligations (the BCP analog of EPCL UNK — always legal).
  if (label === "CL:UNC") {
    if (input.primary?.operator) errors.push("CL:UNC (unclassified) must not carry a primary operator");
    return errors;
  }

  const disputed = input.disputed === true || label === "CL:DIS";
  const altCount = input.disputedAlternatives?.length ?? 0;

  // MBC gate (RULE MBC-1 / AP-B4): all four conditions must be recorded; their
  // four-of-four conjunction is the paradigm-breakthrough bar. Evaluated first
  // because the primary-operator requirement (GO-4) depends on it.
  const mbc = input.mbcCheck ?? null;
  let mbcComplete = false;
  let qualifies = false;
  if (!mbc) {
    errors.push("mbcCheck is required (MBC-1..4); a classification must check the minimal breakthrough condition");
  } else {
    const missing = MBC_CONDITIONS.filter((c) => typeof mbc[c] !== "boolean");
    if (missing.length > 0) {
      errors.push(`mbcCheck must record all four conditions as booleans; missing/invalid: ${missing.join(", ")}`);
    } else {
      mbcComplete = true;
      qualifies = MBC_CONDITIONS.every((c) => mbc[c] === true);
    }
  }

  // CL-1 / GO-4 / AX-B5 / AP-B3: a load-bearing primary must be a structural
  // operator (SBO). A *qualifying* breakthrough must name exactly one; a
  // non-qualifying attack (a negative example — no layer transformed) need not,
  // and a disputed classification records competing readings instead.
  const primaryOp = input.primary?.operator ?? null;
  if (primaryOp) {
    if (!STRUCTURAL_OPERATOR_SET.has(primaryOp)) {
      errors.push(
        `primary operator must be a structural operator (SBO-1..7), got ${primaryOp} ` +
          "(AX-B5/AP-B3: a GBO is generative, never primary)",
      );
    }
  } else if (!disputed && mbcComplete && qualifies) {
    errors.push(
      "a qualifying breakthrough requires a primary SBO (GO-4: a GBO-only or operator-less " +
        "classification is incomplete); use CL:DIS to record a genuine dispute",
    );
  }

  // CL-6 / GO-3 / AP-B9: every generative entry records HOW the move was found and
  // must be a GBO; GBO-2 (aesthetic compression) is the least grounded operator and
  // may never be asserted as VRF.
  for (const gen of input.generative ?? []) {
    const op = gen?.operator ?? null;
    if (op && !GENERATIVE_OPERATOR_SET.has(op)) {
      errors.push(`generative operator must be a generative operator (GBO-1/GBO-2), got ${op} (CL-6)`);
    }
    if (op === "GBO-2" && gen?.status === "VRF") {
      errors.push(
        "GBO-2 generative entry may not have status VRF (GO-3/AP-B9: aesthetic selection is not VRF-grounded; use CNJ)",
      );
    }
  }

  // CL:DIS is always valid, but a bare dispute with no competing readings is not
  // auditable. CL-4: a CNJ primary must likewise name the alternative reading that
  // applies if the primary is rejected.
  if (disputed && altCount < 1) {
    errors.push("a disputed classification (disputed=true or CL:DIS) requires ≥1 disputedAlternatives");
  }
  if (primaryOp && input.primary?.status === "CNJ" && altCount < 1) {
    errors.push("a CNJ primary assignment requires ≥1 disputedAlternatives (CL-4: state the alternative reading)");
  }

  // `qualifies` is derived and may not contradict the MBC check; an attack that
  // fails the bar must say WHY via an nqCode; a qualifying one must not.
  if (mbcComplete) {
    if (typeof input.qualifies === "boolean" && input.qualifies !== qualifies) {
      errors.push(
        `qualifies (${input.qualifies}) must equal the MBC-1..4 conjunction (${qualifies}); it is derived, not asserted`,
      );
    }
    if (qualifies && input.nqCode) {
      errors.push(`a qualifying breakthrough (MBC-1..4 all true) must not carry an nqCode (got ${input.nqCode})`);
    }
    if (!qualifies && !input.nqCode) {
      errors.push(
        "a non-qualifying attack (some MBC condition false) requires an nqCode " +
          "(NQ:WFR/CNF/ENG/REF) stating why it fails the bar",
      );
    }
  }

  return errors;
}

export interface MonitorWatch {
  id: string;
  effect: WatchEffect;
  status?: WatchStatus | null;
  affects: { directionId?: string | null; claimId?: string | null; factId?: string | null };
  resultingStatus?: string | null;
}

export interface MonitorObservation {
  id?: string;
  watchId: string;
  evidenceType?: EvidenceType | null;
}

export interface MonitorDelta {
  watchId: string;
  effect: WatchEffect;
  evidenceType: EvidenceType;
  affects: MonitorWatch["affects"];
}

export function monitorWatches(input: { watches: MonitorWatch[]; observations?: MonitorObservation[] }): {
  triggered: MonitorDelta[];
  frontierDeltas: Array<{ directionId: string; status: string; basis: string }>;
  verdictDeltas: Array<{ claimId?: string | null; verdict: ProblemVerdict; basis: string }>;
  factDeltas: Array<{ factId: string; provisional?: boolean; refuted?: boolean; basis: string }>;
  pending: string[];
} {
  const obsByWatch = new Map<string, MonitorObservation[]>();
  for (const observation of input.observations ?? []) {
    const bucket = obsByWatch.get(observation.watchId) ?? [];
    bucket.push(observation);
    obsByWatch.set(observation.watchId, bucket);
  }

  const triggered: MonitorDelta[] = [];
  const frontierDeltas: Array<{ directionId: string; status: string; basis: string }> = [];
  const verdictDeltas: Array<{ claimId?: string | null; verdict: ProblemVerdict; basis: string }> = [];
  const factDeltas: Array<{ factId: string; provisional?: boolean; refuted?: boolean; basis: string }> = [];
  const pending: string[] = [];

  for (const watch of input.watches) {
    if (watch.status === "dismissed") continue;
    const usableObservations = (obsByWatch.get(watch.id) ?? []).filter(
      (observation) => !WEAK_MONITOR_EVIDENCE.has(observation.evidenceType ?? "E:CMP"),
    );
    if (usableObservations.length === 0) {
      pending.push(watch.id);
      continue;
    }

    const evidenceType = usableObservations[0]?.evidenceType ?? "E:CMP";
    triggered.push({ watchId: watch.id, effect: watch.effect, evidenceType, affects: watch.affects });

    switch (watch.effect) {
      case "solves-problem":
        verdictDeltas.push({ claimId: watch.affects.claimId, verdict: "V:SOL", basis: watch.id });
        break;
      case "unblocks-direction":
      case "advances-frontier":
        if (watch.affects.directionId) {
          frontierDeltas.push({
            directionId: watch.affects.directionId,
            status: watch.resultingStatus ?? "FR:PRM",
            basis: watch.id,
          });
        }
        break;
      case "excludes-direction":
        if (watch.affects.directionId) {
          frontierDeltas.push({ directionId: watch.affects.directionId, status: "FR:DED", basis: watch.id });
        }
        break;
      case "confirms-fact":
        if (watch.affects.factId) factDeltas.push({ factId: watch.affects.factId, provisional: false, basis: watch.id });
        break;
      case "refutes-fact":
        if (watch.affects.factId) factDeltas.push({ factId: watch.affects.factId, refuted: true, basis: watch.id });
        break;
    }
  }

  return { triggered, frontierDeltas, verdictDeltas, factDeltas, pending };
}
