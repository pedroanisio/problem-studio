// src/domain extension zone — FRAME §8 backend success metrics (data-backed).
//
// Pure, deterministic computation of the §8 metrics that ARE derivable from
// stored rows. PALS's LAW / Rule 2: a metric that requires information the system
// does not have (recall needs labeled ground truth; uptime/latency are
// operational) is reported `null` with a `note`, never fabricated.
//
// Key signal: a dedup verdict resolved `kept_distinct` is a human override =
// "actually distinct" — exactly §8.1's false-positive measure. `merged` = a
// confirmed duplicate. So among RESOLVED entity-equivalence verdicts:
//   falsePositiveRate = keptDistinct / resolved
//   precisionProxy    = merged      / resolved   (of flagged dups, % truly dup)

export interface MetricsInput {
  /** The problem's claims (kind is enough). */
  claims: Array<{ kind: string }>;
  factCount: number;
  evidenceCount: number;
  /** Limitation rows for the problem (hypothesisId null = problem-level). */
  limitations: Array<{ hypothesisId: string | null }>;
  /** entity_equivalence dedup verdicts scoped to this problem. */
  dedupVerdicts: Array<{ reviewOutcome: string | null }>;
}

export interface ProblemMetrics {
  deduplicationAccuracy: {
    flaggedTotal: number;
    merged: number;
    keptDistinct: number;
    pending: number;
    /** merged / (merged + keptDistinct), or null when nothing is resolved yet. */
    precisionProxy: number | null;
    /** keptDistinct / (merged + keptDistinct), or null when nothing is resolved. */
    falsePositiveRate: number | null;
    /** Not derivable without labeled ground truth. */
    recall: null;
    note: string;
  };
  researchQuality: {
    claimCount: number;
    evidenceCount: number;
    /** evidenceCount / claimCount (§8.2 evidence density), or null if no claims. */
    evidenceDensity: number | null;
    hypothesisCount: number;
    hypothesesWithLimitation: number;
    /** hypothesesWithLimitation / hypothesisCount (§8.2 limitation honesty). */
    limitationHonesty: number | null;
  };
  reliability: { note: string };
}

const ratio = (num: number, denom: number): number | null => (denom > 0 ? num / denom : null);

export function computeProblemMetrics(input: MetricsInput): ProblemMetrics {
  const { claims, factCount, evidenceCount, limitations, dedupVerdicts } = input;

  const merged = dedupVerdicts.filter((v) => v.reviewOutcome === "merged").length;
  const keptDistinct = dedupVerdicts.filter((v) => v.reviewOutcome === "kept_distinct").length;
  const pending = dedupVerdicts.filter((v) => v.reviewOutcome == null).length;
  const resolved = merged + keptDistinct;

  const claimCount = claims.length;
  const hypothesisCount = claims.filter((c) => c.kind === "hypothesis").length;
  const hypothesesWithLimitation = new Set(
    limitations.map((l) => l.hypothesisId).filter((id): id is string => id != null),
  ).size;

  return {
    deduplicationAccuracy: {
      flaggedTotal: dedupVerdicts.length,
      merged,
      keptDistinct,
      pending,
      precisionProxy: ratio(merged, resolved),
      falsePositiveRate: ratio(keptDistinct, resolved),
      recall: null,
      note:
        "precisionProxy/falsePositiveRate are over RESOLVED entity_equivalence verdicts " +
        "(kept_distinct = human override 'actually distinct'). recall needs labeled ground truth — not derivable.",
    },
    researchQuality: {
      claimCount,
      evidenceCount,
      evidenceDensity: ratio(evidenceCount, claimCount),
      hypothesisCount,
      hypothesesWithLimitation,
      limitationHonesty: ratio(hypothesesWithLimitation, hypothesisCount),
    },
    reliability: {
      note: "Uptime / dedup latency / SPARQL latency are operational metrics exposed at /metrics (Prometheus); not derivable from stored data.",
    },
  };
}
