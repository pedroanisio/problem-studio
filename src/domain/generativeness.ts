// src/domain extension zone — FRAME Phase 3 (Evaluate) generativeness scoring.
//
// The deterministic core of the Evaluation phase: given a problem's claims, the
// claim→claim relationship graph, findings, and citations, compute a per-
// hypothesis generativeness scorecard (product-definition §2.5 / §6.5). Pure and
// total — ZERO model calls, ZERO DB access — so it is fully unit-testable and a
// score is a deterministic function of the rows.
//
// PALS's LAW / honesty (CLAUDE.md Rule 2): a sub-score whose denominator is
// undefined for a hypothesis (e.g. no findings test it) is reported as `null`
// with a `note`, NOT faked as 0. The total sums only the available sub-scores
// and flags `partial` so a caller never mistakes "not measurable" for "scored 0".
//
// Each of the five sub-scores carries weight 0.2; a fully-measurable hypothesis
// therefore totals in [0, 1]. Semantics (all 1-hop over the relationship graph,
// `from → to`, where `to` is the more-foundational claim):
//   inputCoverage     = claims pointing to H            / all claims
//   synthesisPower    = interpretive-under-H from a postulate / interpretive-under-H
//   frontierExpansion = findings testing H that support / findings testing H
//   closureImprovement= extends/improves/unifies citations from H∪under / those citations
//   compoundRate      = child hypotheses of H           / all hypotheses

export interface ClaimLite {
  id: string;
  kind: string;
  lifecycleStatus?: string;
}
export interface RelationLite {
  fromClaimId: string;
  toClaimId: string;
  type: string;
}
export interface FindingLite {
  testsHypothesisId: string | null;
  outcome: string | null;
}
export interface CitationLite {
  citingClaimId: string;
  kind: string;
}

export interface SubScore {
  /** Ratio in [0,1], or null when the denominator is undefined for this hypothesis. */
  value: number | null;
  /** value × 0.2, or null. */
  weighted: number | null;
  numerator: number;
  denominator: number | null;
  /** Present only when value is null — why it could not be measured. */
  note?: string;
}

export interface HypothesisGenerativeness {
  hypothesisId: string;
  inputCoverage: SubScore;
  synthesisPower: SubScore;
  frontierExpansion: SubScore;
  closureImprovement: SubScore;
  compoundRate: SubScore;
  /** Sum of the available (non-null) weighted sub-scores, in [0,1]. */
  total: number;
  /** How many of the 5 sub-scores were measurable (0–5). */
  availableSubScores: number;
  /** True when fewer than 5 sub-scores were measurable. */
  partial: boolean;
}

export interface GenerativenessInput {
  claims: ClaimLite[];
  relationships: RelationLite[];
  findings: FindingLite[];
  citations: CitationLite[];
}

const WEIGHT = 0.2;
const CLOSURE_KINDS = new Set(["extends", "improves", "unifies"]);
const DERIVE_TYPES = new Set(["depends_on", "implies", "specializes", "refines"]);

function sub(numerator: number, denominator: number | null, note: string): SubScore {
  if (denominator == null || denominator === 0) {
    return { value: null, weighted: null, numerator, denominator, note };
  }
  const value = numerator / denominator;
  return { value, weighted: value * WEIGHT, numerator, denominator };
}

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

/**
 * Score the generativeness of every hypothesis-kind claim in the input.
 * Returns one scorecard per hypothesis (empty array when there are none).
 */
export function scoreGenerativeness(input: GenerativenessInput): HypothesisGenerativeness[] {
  const { claims, relationships, findings, citations } = input;
  const claimById = new Map(claims.map((c) => [c.id, c]));
  const totalClaims = claims.length;
  const hypotheses = claims.filter((c) => c.kind === "hypothesis");
  const totalHypotheses = hypotheses.length;
  const postulateIds = new Set(claims.filter((c) => c.kind === "postulate").map((c) => c.id));

  const incoming = groupBy(relationships, (r) => r.toClaimId); // claims pointing AT a target
  const outgoing = groupBy(relationships, (r) => r.fromClaimId); // a claim's own edges

  return hypotheses.map((h) => {
    const underIds = new Set((incoming.get(h.id) ?? []).map((r) => r.fromClaimId));
    const underClaims = [...underIds].map((id) => claimById.get(id)).filter(Boolean) as ClaimLite[];

    // 1. inputCoverage
    const inputCoverage = sub(underIds.size, totalClaims || null, "no claims in this problem");

    // 2. synthesisPower — interpretive claims under H that derive from a postulate
    const interpUnder = underClaims.filter((c) => c.kind === "interpretive");
    const interpFromPostulate = interpUnder.filter((c) =>
      (outgoing.get(c.id) ?? []).some((r) => DERIVE_TYPES.has(r.type) && postulateIds.has(r.toClaimId)),
    );
    const synthesisPower = sub(interpFromPostulate.length, interpUnder.length || null, "no interpretive claims under this hypothesis");

    // 3. frontierExpansion — findings testing H, fraction that support
    const testingH = findings.filter((f) => f.testsHypothesisId === h.id);
    const supporting = testingH.filter((f) => f.outcome === "supports");
    const frontierExpansion = sub(supporting.length, testingH.length || null, "no findings test this hypothesis");

    // 4. closureImprovement — improving citations among all citations from H ∪ under
    const scope = new Set<string>([h.id, ...underIds]);
    const citFromScope = citations.filter((c) => scope.has(c.citingClaimId));
    const improving = citFromScope.filter((c) => CLOSURE_KINDS.has(c.kind));
    const closureImprovement = sub(improving.length, citFromScope.length || null, "no citations from this hypothesis");

    // 5. compoundRate — child hypotheses of H over all hypotheses
    const childHypotheses = underClaims.filter((c) => c.kind === "hypothesis");
    const compoundRate = sub(childHypotheses.length, totalHypotheses || null, "no hypotheses in this problem");

    const subs = [inputCoverage, synthesisPower, frontierExpansion, closureImprovement, compoundRate];
    const available = subs.filter((s) => s.weighted != null);
    const total = available.reduce((acc, s) => acc + (s.weighted as number), 0);

    return {
      hypothesisId: h.id,
      inputCoverage,
      synthesisPower,
      frontierExpansion,
      closureImprovement,
      compoundRate,
      total,
      availableSubScores: available.length,
      partial: available.length < 5,
    };
  });
}
