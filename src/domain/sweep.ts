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

export interface SweepJustificationSet {
  id: string;
  claimId: string;
  members: string[];
}

export interface SweepPlanOptions {
  /**
   * ADR-0010/0012 opt-in weakest-link cap, evaluated PER JUSTIFICATION SET
   * (VISION v2): a claim survives if at least one of its sets meets the
   * requirement (VRF needs all members VRF; DRV needs {VRF, DRV}), to a
   * fixpoint. OFF by default.
   */
  weakestLink?: boolean;
}

const STRENGTH_REQUIREMENT: Readonly<Record<string, ReadonlySet<string>>> = {
  VRF: new Set(["VRF"]),
  DRV: new Set(["VRF", "DRV"]),
};

/**
 * ADR-0012: justification is disjunctive. A claim's sets are its explicit
 * justification sets when any exist (explicit OVERRIDES implicit); otherwise
 * its depends_on edges form one implicit conjunctive set — which is exactly
 * the v1 semantics, so ledgers without sets derive unchanged.
 */
function setsByClaim(input: {
  relationships: SweepRelationship[];
  justificationSets?: SweepJustificationSet[];
}): Map<string, string[][]> {
  const result = new Map<string, string[][]>();
  for (const set of input.justificationSets ?? []) {
    const list = result.get(set.claimId) ?? [];
    list.push(set.members);
    result.set(set.claimId, list);
  }
  const implicit = new Map<string, string[]>();
  for (const rel of input.relationships) {
    if (rel.type !== "depends_on") continue;
    const list = implicit.get(rel.fromClaimId) ?? [];
    list.push(rel.toClaimId);
    implicit.set(rel.fromClaimId, list);
  }
  for (const [claimId, deps] of implicit) {
    if (!result.has(claimId)) result.set(claimId, [deps]);
  }
  return result;
}

export function planSweepDemotions(
  input: {
    claims: SweepClaim[];
    relationships: SweepRelationship[];
    justificationSets?: SweepJustificationSet[];
  },
  options: SweepPlanOptions = {},
): SweepDemotion[] {
  const claims = new Map(input.claims.map((c) => [c.id, c]));
  const sets = setsByClaim(input);

  const planned = new Map<string, { from: string; causes: Set<string> }>();
  const invalidHere = (id: string): boolean => {
    const claim = claims.get(id);
    return claim !== undefined && isInvalid(claim);
  };
  // Causes trace to the invalid ROOTS: a member demoted this sweep passes its
  // own causes upward, so "A depends on B depends on refuted C" names C.
  const rootCauses = (id: string): Set<string> =>
    invalidHere(id) ? new Set([id]) : (planned.get(id)?.causes ?? new Set([id]));

  // Pass 1 (always on): refuted/superseded roots collapse justification.
  let changed = true;
  while (changed) {
    changed = false;
    for (const claim of input.claims) {
      if (planned.has(claim.id)) continue;
      if (!DEMOTABLE.has(claim.qualityStatus)) continue;
      if (isInvalid(claim)) continue;
      const claimSets = sets.get(claim.id);
      if (!claimSets || claimSets.length === 0) continue;
      const failing = (member: string) => invalidHere(member) || planned.has(member);
      if (claimSets.every((members) => members.some(failing))) {
        const causes = new Set<string>();
        for (const members of claimSets) {
          for (const member of members) {
            if (failing(member)) for (const root of rootCauses(member)) causes.add(root);
          }
        }
        planned.set(claim.id, { from: claim.qualityStatus, causes });
        changed = true;
      }
    }
  }

  // Pass 2 (opt-in): the weakest-link cap, per set, to a fixpoint.
  if (options.weakestLink) {
    const effective = (id: string): string =>
      planned.has(id) ? "OPN" : (claims.get(id)?.qualityStatus ?? "OPN");
    changed = true;
    while (changed) {
      changed = false;
      for (const claim of input.claims) {
        if (planned.has(claim.id)) continue;
        const requirement = STRENGTH_REQUIREMENT[claim.qualityStatus];
        if (!requirement) continue;
        if (isInvalid(claim)) continue;
        const claimSets = sets.get(claim.id);
        if (!claimSets || claimSets.length === 0) continue;
        const weakOf = (members: string[]) => members.filter((m) => !requirement.has(effective(m)));
        if (claimSets.every((members) => weakOf(members).length > 0)) {
          const causes = new Set<string>();
          for (const members of claimSets) for (const weak of weakOf(members)) causes.add(weak);
          planned.set(claim.id, { from: claim.qualityStatus, causes });
          changed = true;
        }
      }
    }
  }

  return [...planned.entries()].map(([claimId, entry]) => ({
    claimId,
    from: entry.from,
    to: "OPN" as const,
    causes: [...entry.causes].sort(),
  }));
}
