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
] as const;
export const CLAIM_RELATIONSHIP_TYPES = [
  "implies",
  "depends_on",
  "supports",
  "contradicts",
  "specializes",
  "refines",
] as const;

export type QualityStatus = (typeof QUALITY_STATUSES)[number];
export type LifecyclePhase = (typeof LIFECYCLE_PHASES)[number];
export type FrameLifecycleLabel = (typeof FRAME_LIFECYCLE_LABELS)[number];
export type FrameConfidenceLevel = (typeof FRAME_CONFIDENCE_LEVELS)[number];
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];
export type ClaimRelationshipType = (typeof CLAIM_RELATIONSHIP_TYPES)[number];

export interface ClaimState {
  qualityStatus: QualityStatus;
  lifecyclePhase: LifecyclePhase;
}

const MEDIUM_OR_STRONG_EVIDENCE = new Set<EvidenceType>(["E:PRF", "E:CMP", "E:ENM", "E:REF"]);
const STRONG_OR_DERIVED_EVIDENCE = new Set<EvidenceType>(["E:PRF", "E:CMP", "E:ENM", "E:DRV"]);
const DAG_EDGE_TYPES = new Set<ClaimRelationshipType>(["implies", "depends_on"]);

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

export function frameConfidenceLevel(qualityStatus: QualityStatus): FrameConfidenceLevel {
  switch (qualityStatus) {
    case "VRF":
      return "verified";
    case "RCL":
    case "ASR":
      return "high";
    case "DRV":
      return "moderate";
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

export function assertClaimEvidenceConsistency(
  claim: { qualityStatus: QualityStatus },
  evidence: Array<{ evidenceType: EvidenceType }>,
): string[] {
  const types = new Set(evidence.map((e) => e.evidenceType));
  const errs: string[] = [];
  if (claim.qualityStatus === "VRF" && !evidence.some((e) => MEDIUM_OR_STRONG_EVIDENCE.has(e.evidenceType))) {
    errs.push("VRF requires evidence in {E:PRF,E:CMP,E:ENM,E:REF}");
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
  clauses: Array<{ status: "CS:SAT" | "CS:VIO" | "CS:UCK" | "CS:UPV"; verdictCritical: boolean }>,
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
