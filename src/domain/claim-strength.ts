// ADR-0012 — strength propagation (VISION v2 "Evidence has strength" +
// justification sets). strength(S) = min over the set's members and the
// claim's own valid supporting evidence; strength_now(claim) = max over its
// sets. Order (the vision's tier listing; a citation is never silently equal
// to a rerun): witnessed > checked > measured > cited. Strength never
// increases by repetition — only a stronger ROUTE raises it.

export type ClaimStrength = "witnessed" | "checked" | "measured" | "cited";

const RANK: Readonly<Record<ClaimStrength, number>> = {
  witnessed: 4,
  checked: 3,
  measured: 2,
  cited: 1,
};

export interface StrengthEvidence {
  claimId: string;
  strength: string | null | undefined;
  lifecycle?: string | null;
  supports?: boolean | null;
}

export function deriveClaimStrengths(input: {
  claims: Array<{ id: string }>;
  relationships: Array<{ fromClaimId: string; toClaimId: string; type: string }>;
  justificationSets: Array<{ id: string; claimId: string; members: string[] }>;
  evidence: StrengthEvidence[];
}): Map<string, ClaimStrength> {
  // Direct strength: the claim's best VALID supporting evidence.
  const direct = new Map<string, ClaimStrength>();
  for (const row of input.evidence) {
    if (row.supports !== true) continue;
    if (row.lifecycle === "voided") continue;
    const strength = row.strength as ClaimStrength | null | undefined;
    if (strength == null || !(strength in RANK)) continue;
    const current = direct.get(row.claimId);
    if (current === undefined || RANK[strength] > RANK[current]) direct.set(row.claimId, strength);
  }

  // Sets: explicit override; otherwise the implicit depends_on set (ADR-0012).
  const sets = new Map<string, string[][]>();
  for (const set of input.justificationSets) {
    const list = sets.get(set.claimId) ?? [];
    list.push(set.members);
    sets.set(set.claimId, list);
  }
  const implicit = new Map<string, string[]>();
  for (const rel of input.relationships) {
    if (rel.type !== "depends_on") continue;
    const list = implicit.get(rel.fromClaimId) ?? [];
    list.push(rel.toClaimId);
    implicit.set(rel.fromClaimId, list);
  }
  for (const [claimId, deps] of implicit) {
    if (!sets.has(claimId)) sets.set(claimId, [deps]);
  }

  const memo = new Map<string, ClaimStrength | undefined>();
  const walk = (id: string, path: Set<string>): ClaimStrength | undefined => {
    if (memo.has(id)) return memo.get(id);
    if (path.has(id)) return undefined; // cycles are unrepresentable; defend anyway
    path.add(id);
    const own = direct.get(id);
    const claimSets = sets.get(id) ?? [];
    let best: ClaimStrength | undefined;
    for (const members of claimSets) {
      let setMin: ClaimStrength | undefined = own;
      let complete = true;
      for (const member of members) {
        const memberStrength = walk(member, path);
        if (memberStrength === undefined) {
          complete = false;
          break;
        }
        if (setMin === undefined || RANK[memberStrength] < RANK[setMin]) setMin = memberStrength;
      }
      if (!complete || setMin === undefined) continue;
      if (best === undefined || RANK[setMin] > RANK[best]) best = setMin;
    }
    path.delete(id);
    // With no sets, strength is the claim's own evidence. With sets, the best
    // complete route carries it; if no route is complete the claim falls back
    // to its own evidence (a route under construction does not erase direct
    // support).
    const final = claimSets.length === 0 ? own : (best ?? own);
    memo.set(id, final);
    return final;
  };

  const strengths = new Map<string, ClaimStrength>();
  for (const claim of input.claims) {
    const strength = walk(claim.id, new Set());
    if (strength !== undefined) strengths.set(claim.id, strength);
  }
  return strengths;
}
