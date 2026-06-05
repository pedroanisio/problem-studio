// src/domain extension zone — FRAME Phase 3 (Evaluate) "Next Researcher" brief.
//
// A DETERMINISTIC projection (product-definition §6.5) summarizing, per
// hypothesis, what was proved / disproved / left open, the child hypotheses it
// spawned, its documented limitations, and its generativeness. PALS's LAW: this
// is a projection of stored rows — NOT generated prose. No model calls; the
// brief is a function of the data. (FRAME uses an LLM only for canonical-form
// extraction; §10.)

import {
  scoreGenerativeness,
  type CitationLite,
  type ClaimLite,
  type FindingLite,
  type RelationLite,
} from "./generativeness.js";

export interface BriefClaim extends ClaimLite {
  lifecycleStatus: string;
  statement: string;
}
export interface DisputeLite {
  claimId1: string;
  claimId2: string;
  outcome: string;
}
export interface LimitationLite {
  id: string;
  hypothesisId: string | null;
  statement: string;
  scope: string | null;
}

export interface HypothesisBrief {
  hypothesisId: string;
  statement: string;
  lifecycleStatus: string;
  proved: { lifecycleProven: boolean; findingsSupporting: number };
  disproved: { lifecycleRefuted: boolean; findingsRefuting: number };
  open: { findingsInconclusive: number; openDisputes: number; dependentClaimsUnsettled: number };
  childHypotheses: Array<{ id: string; statement: string; lifecycleStatus: string }>;
  limitations: Array<{ id: string; statement: string; scope: string | null }>;
  generativeness: { total: number; partial: boolean; availableSubScores: number };
}

export interface ProblemBrief {
  problemId: string;
  hypothesisCount: number;
  hypotheses: HypothesisBrief[];
  /** Limitations recorded at the problem level (hypothesisId is null). */
  problemLimitations: Array<{ id: string; statement: string; scope: string | null }>;
}

export interface BriefInput {
  problemId: string;
  claims: BriefClaim[];
  relationships: RelationLite[];
  findings: FindingLite[];
  citations: CitationLite[];
  disputes: DisputeLite[];
  limitations: LimitationLite[];
}

const UNSETTLED = new Set(["asserted", "assumed"]);
const INCONCLUSIVE = new Set(["inconclusive", "partial"]);
const DERIVE_TYPES = new Set(["depends_on", "implies", "specializes", "refines"]);

export function buildProblemBrief(input: BriefInput): ProblemBrief {
  const { problemId, claims, relationships, findings, citations, disputes, limitations } = input;
  const claimById = new Map(claims.map((c) => [c.id, c]));
  const hypotheses = claims.filter((c) => c.kind === "hypothesis");

  // Reuse the generativeness scorer (same inputs) and index by hypothesis id.
  const genByHyp = new Map(
    scoreGenerativeness({ claims, relationships, findings, citations }).map((g) => [g.hypothesisId, g]),
  );

  // Claims pointing AT a hypothesis (its "under" set), grouped by target.
  const incoming = new Map<string, RelationLite[]>();
  for (const r of relationships) {
    const list = incoming.get(r.toClaimId);
    if (list) list.push(r);
    else incoming.set(r.toClaimId, [r]);
  }

  const hypBriefs: HypothesisBrief[] = hypotheses.map((h) => {
    const testing = findings.filter((f) => f.testsHypothesisId === h.id);
    const findingsSupporting = testing.filter((f) => f.outcome === "supports").length;
    const findingsRefuting = testing.filter((f) => f.outcome === "refutes").length;
    const findingsInconclusive = testing.filter((f) => f.outcome != null && INCONCLUSIVE.has(f.outcome)).length;

    const openDisputes = disputes.filter(
      (d) => d.outcome === "open" && (d.claimId1 === h.id || d.claimId2 === h.id),
    ).length;

    const underRels = incoming.get(h.id) ?? [];
    const underClaims = underRels
      .map((r) => claimById.get(r.fromClaimId))
      .filter(Boolean) as BriefClaim[];
    const dependentClaimsUnsettled = underClaims.filter((c) => UNSETTLED.has(c.lifecycleStatus)).length;

    const childHypotheses = underRels
      .filter((r) => DERIVE_TYPES.has(r.type))
      .map((r) => claimById.get(r.fromClaimId))
      .filter((c): c is BriefClaim => !!c && c.kind === "hypothesis")
      .map((c) => ({ id: c.id, statement: c.statement, lifecycleStatus: c.lifecycleStatus }));

    const hypLimitations = limitations
      .filter((l) => l.hypothesisId === h.id)
      .map((l) => ({ id: l.id, statement: l.statement, scope: l.scope }));

    const g = genByHyp.get(h.id);

    return {
      hypothesisId: h.id,
      statement: h.statement,
      lifecycleStatus: h.lifecycleStatus,
      proved: { lifecycleProven: h.lifecycleStatus === "proven", findingsSupporting },
      disproved: { lifecycleRefuted: h.lifecycleStatus === "refuted", findingsRefuting },
      open: { findingsInconclusive, openDisputes, dependentClaimsUnsettled },
      childHypotheses,
      limitations: hypLimitations,
      generativeness: g
        ? { total: g.total, partial: g.partial, availableSubScores: g.availableSubScores }
        : { total: 0, partial: true, availableSubScores: 0 },
    };
  });

  return {
    problemId,
    hypothesisCount: hypBriefs.length,
    hypotheses: hypBriefs,
    problemLimitations: limitations
      .filter((l) => l.hypothesisId == null)
      .map((l) => ({ id: l.id, statement: l.statement, scope: l.scope })),
  };
}
