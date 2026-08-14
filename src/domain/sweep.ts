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

export function planSweepDemotions(input: {
  claims: SweepClaim[];
  relationships: SweepRelationship[];
}): SweepDemotion[] {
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

  const plan: SweepDemotion[] = [];
  for (const claim of input.claims) {
    if (!DEMOTABLE.has(claim.qualityStatus)) continue;
    if (isInvalid(claim)) continue;
    const roots = walk(claim.id, new Set());
    const causes = [...roots].filter((r) => r !== claim.id).sort();
    if (causes.length > 0) {
      plan.push({ claimId: claim.id, from: claim.qualityStatus, to: "OPN", causes });
    }
  }
  return plan;
}
