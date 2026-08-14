// ADR-0009 — the enumeration-sweep demotion planner (FRAME-VISION
// `proved_now`). Pure derivation over the claims + depends_on DAG:
//
//   proved_now := admissible_evidence AND verifier_passes AND
//                 no required dependency is refuted or out of context
//
// A claim in {VRF, DRV} with a depends_on path to an INVALID node — quality
// RFT, or lifecycle refuted/superseded — is demoted to OPN. The plan carries
// the invalid roots (`causes`) so the demotion preserves the path, not just
// the verdict. Only `depends_on` edges carry justification; supports/implies/
// contradicts &c. never propagate. The DAG guard makes cycles unrepresentable,
// but the walk is memoized and terminates regardless.

export interface SweepClaim {
  id: string;
  qualityStatus: string;
  lifecycleStatus?: string | null;
}

export interface SweepRelationship {
  fromClaimId: string;
  toClaimId: string;
  type: string;
}

export interface SweepDemotion {
  claimId: string;
  from: string;
  to: "OPN";
  /** The invalid roots (refuted/superseded claims) this claim's justification reaches, sorted. */
  causes: string[];
}

const DEMOTABLE = new Set(["VRF", "DRV"]);
const INVALID_LIFECYCLES = new Set(["refuted", "superseded"]);

function isInvalid(claim: SweepClaim): boolean {
  return claim.qualityStatus === "RFT" || INVALID_LIFECYCLES.has(String(claim.lifecycleStatus ?? ""));
}

export interface SweepPlanOptions {
  /**
   * ADR-0010 opt-in weakest-link cap: a claim may never be more strongly
   * established than its weakest required dependency — VRF requires all
   * depends_on dependencies VRF; DRV requires {VRF, DRV}. Applied to a
   * fixpoint (a demotion can weaken the claim above it). OFF by default:
   * retroactive enforcement would mass-demote legacy ledgers (ADR-0009 §3).
   */
  weakestLink?: boolean;
}

const STRENGTH_REQUIREMENT: Readonly<Record<string, ReadonlySet<string>>> = {
  VRF: new Set(["VRF"]),
  DRV: new Set(["VRF", "DRV"]),
};

export function planSweepDemotions(
  input: {
    claims: SweepClaim[];
    relationships: SweepRelationship[];
  },
  options: SweepPlanOptions = {},
): SweepDemotion[] {
  const claims = new Map(input.claims.map((c) => [c.id, c]));
  const dependencies = new Map<string, string[]>();
  for (const rel of input.relationships) {
    if (rel.type !== "depends_on") continue;
    const list = dependencies.get(rel.fromClaimId) ?? [];
    list.push(rel.toClaimId);
    dependencies.set(rel.fromClaimId, list);
  }

  // reachableInvalid(id) = the set of invalid roots reachable from id via
  // depends_on (the node itself counts when invalid). Memoized DFS.
  const memo = new Map<string, Set<string>>();
  const walk = (id: string, path: Set<string>): Set<string> => {
    const cached = memo.get(id);
    if (cached) return cached;
    const result = new Set<string>();
    const claim = claims.get(id);
    if (claim && isInvalid(claim)) result.add(id);
    if (!path.has(id)) {
      path.add(id);
      for (const dep of dependencies.get(id) ?? []) {
        for (const root of walk(dep, path)) result.add(root);
      }
      path.delete(id);
    }
    memo.set(id, result);
    return result;
  };

  const planned = new Map<string, SweepDemotion>();
  for (const claim of input.claims) {
    if (!DEMOTABLE.has(claim.qualityStatus)) continue;
    if (isInvalid(claim)) continue;
    const roots = walk(claim.id, new Set());
    const causes = [...roots].filter((r) => r !== claim.id).sort();
    if (causes.length > 0) {
      planned.set(claim.id, { claimId: claim.id, from: claim.qualityStatus, to: "OPN", causes });
    }
  }

  if (options.weakestLink) {
    // Fixpoint: evaluate against EFFECTIVE statuses (planned demotions count
    // as OPN), so a demoted middle claim weakens the claim above it.
    const effective = new Map(input.claims.map((c) => [c.id, c.qualityStatus]));
    for (const id of planned.keys()) effective.set(id, "OPN");
    let changed = true;
    while (changed) {
      changed = false;
      for (const claim of input.claims) {
        if (planned.has(claim.id)) continue;
        const requirement = STRENGTH_REQUIREMENT[claim.qualityStatus];
        if (!requirement) continue;
        if (isInvalid(claim)) continue;
        const weak = (dependencies.get(claim.id) ?? [])
          .filter((dep) => !requirement.has(effective.get(dep) ?? "OPN"))
          .sort();
        if (weak.length > 0) {
          planned.set(claim.id, { claimId: claim.id, from: claim.qualityStatus, to: "OPN", causes: weak });
          effective.set(claim.id, "OPN");
          changed = true;
        }
      }
    }
  }

  return [...planned.values()];
}
