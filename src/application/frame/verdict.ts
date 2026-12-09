// HUMAN-OWNED (src/application extension zone).
//
// ADR-0035 — the problem verdict, re-derived from the evidence graph.
//
// The verdict used to read two authored inputs: each clause's `status`, and the
// bare EXISTENCE of a GT-3 gate record. Both are rows anyone may write, so V:SOL
// was reachable with no claim, evidence or verification anywhere in the ledger.
// Now:
//
//   • a verdict-critical CS:SAT counts only while the claim the clause names is
//     established (VRF/DRV, active, not quarantined) — `bindClausesToClaims`;
//   • only a GT-3 record naming a trial of the problem whose canary battery
//     passes in both directions can carry V:SOL — `isSolutionGate`.
//
// Because the clause now depends on a claim, the verdict must move when the
// claim moves. Every path that changes a claim's epistemic state therefore calls
// `recomputeVerdictsForClaims`: the authored PATCH, the sweep's demotions,
// quarantine and its release, and dedup supersession. The sweep additionally
// re-derives the verdict of the problem it swept, which is how a ledger written
// before this rule converges on it.
//
// One module, so the write gate, the recompute, the direct-PATCH gate and the
// watch-firing path cannot drift into different definitions of "solved".

import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { currentDb } from "../../generated/db.js";
import { claims, clauses, gateRecords, problems, trials } from "../../generated/db/schema.js";
import { enqueueEvent } from "../../generated/outbox.js";
import {
  bindClausesToClaims,
  deriveProblemVerdictFromClauses,
  isSolutionGate,
  type ClauseBackingClaim,
  type ClauseBackingProblem,
  type ClauseStatus,
  type ProblemVerdict,
} from "../../domain/frame-core.js";

const ANY = (x: unknown) => x as any;

/** Why a recompute ran — the `trigger` of the ProblemVerdictChanged event. */
export type VerdictTrigger = "clause-recompute" | "claim-recompute" | "sweep";

/** The claims a set of clauses names, read in the shape the binding needs. */
export async function backingClaims(claimIds: readonly string[], tx: any = currentDb()): Promise<ClauseBackingClaim[]> {
  const ids = [...new Set(claimIds.filter((id) => typeof id === "string" && id.length > 0))];
  if (ids.length === 0) return [];
  const rows = await ANY(
    tx
      .select({
        id: claims.id,
        qualityStatus: claims.qualityStatus,
        lifecyclePhase: claims.lifecyclePhase,
        lifecycleStatus: claims.lifecycleStatus,
        quarantined: claims.quarantined,
      })
      .from(claims),
  ).where(inArray(claims.id, ids));
  return rows as ClauseBackingClaim[];
}

/** The problem's clauses with each verdict-critical CS:SAT checked against its claim. */
export async function boundClauseRowsForProblem(
  problemId: string,
  tx: any = currentDb(),
): Promise<{
  clauses: Array<{ status: ClauseStatus; verdictCritical: boolean }>;
  unbacked: Array<{ clauseId: string; reason: ClauseBackingProblem }>;
}> {
  const rows = (await ANY(
    tx
      .select({ id: clauses.id, status: clauses.status, verdictCritical: clauses.verdictCritical, claimId: clauses.claimId })
      .from(clauses),
  ).where(eq(clauses.problemId, problemId))) as Array<{
    id: string;
    status: ClauseStatus;
    verdictCritical: boolean;
    claimId: string | null;
  }>;
  const named = rows.filter((r) => r.status === "CS:SAT" && r.verdictCritical && r.claimId).map((r) => String(r.claimId));
  return bindClausesToClaims(rows, await backingClaims(named, tx));
}

/** Does the problem hold a GT-3 record that can carry V:SOL? (`isSolutionGate`) */
export async function solutionGatePresent(problemId: string, tx: any = currentDb()): Promise<boolean> {
  const gates = (await ANY(
    tx.select({ gate: gateRecords.gate, problemId: gateRecords.problemId, trialId: gateRecords.trialId }).from(gateRecords),
  ).where(and(eq(gateRecords.problemId, problemId), eq(gateRecords.gate, "GT-3"), isNotNull(gateRecords.trialId)))) as Array<{
    gate: string;
    problemId: string;
    trialId: string | null;
  }>;
  if (gates.length === 0) return false;
  const trialRows = (await ANY(
    tx.select({ id: trials.id, problemId: trials.problemId, canaries: trials.canaries }).from(trials),
  ).where(inArray(trials.id, [...new Set(gates.map((g) => String(g.trialId)))]))) as Array<{
    id: string;
    problemId: string;
    canaries: unknown;
  }>;
  const byId = new Map(trialRows.map((t) => [t.id, t]));
  return gates.some((g) => isSolutionGate(g, byId.get(String(g.trialId))));
}

/** The verdict the record supports, with the current verdict for judgment-verdict preservation. */
export async function deriveVerdictForProblem(
  problemId: string,
  currentVerdict: ProblemVerdict | null,
  tx: any = currentDb(),
): Promise<ReturnType<typeof deriveProblemVerdictFromClauses> & { unbacked: Array<{ clauseId: string; reason: ClauseBackingProblem }> }> {
  const bound = await boundClauseRowsForProblem(problemId, tx);
  const derived = deriveProblemVerdictFromClauses(
    bound.clauses,
    currentVerdict,
    await solutionGatePresent(problemId, tx),
    bound.unbacked.length,
  );
  return { ...derived, unbacked: bound.unbacked };
}

/**
 * Re-derive and store one problem's verdict.
 *
 * `onlyIfChanged` skips the write when verdict, confidence and basis already
 * match. Claim-triggered recomputes use it: a claim PATCH that moves nothing in
 * the verdict must not bump the problem's version, or every client holding the
 * problem's ETag would lose an optimistic-concurrency race it never entered.
 */
export async function recomputeProblemVerdict(
  problemId: string,
  tx: any = currentDb(),
  options: { trigger?: VerdictTrigger; onlyIfChanged?: boolean } = {},
): Promise<void> {
  // Read the current verdict so an asserted judgment verdict (V:IMP/V:ENC/V:OPN)
  // is preserved rather than clobbered to V:UNA by the clause-driven recompute —
  // clauses do not speak to impossibility/existence/openness. A complete verified
  // solution still dominates (see deriveProblemVerdictFromClauses).
  const current = (await ANY(
    tx
      .select({
        verdict: problems.problemVerdict,
        confidence: problems.verdictConfidence,
        basis: problems.verdictBasis,
        tenantId: problems.tenantId,
      })
      .from(problems),
  )
    .where(eq(problems.id, problemId))
    .limit(1)) as Array<{ verdict: string | null; confidence: string | null; basis: string | null; tenantId: string | null }>;
  if (current.length === 0) return;
  const currentVerdict = (current[0].verdict ?? null) as ProblemVerdict | null;
  const derived = await deriveVerdictForProblem(problemId, currentVerdict, tx);
  const confidence = derived.verdictConfidence.toFixed(2);
  if (
    options.onlyIfChanged &&
    derived.problemVerdict === currentVerdict &&
    current[0].confidence != null &&
    Number(current[0].confidence) === Number(confidence) &&
    current[0].basis === derived.verdictBasis
  ) {
    return;
  }
  await ANY(tx.update(problems))
    .set({
      problemVerdict: derived.problemVerdict,
      verdictConfidence: confidence,
      verdictBasis: derived.verdictBasis,
      updatedAt: new Date(),
      version: sql`${problems.version} + 1`,
    })
    .where(eq(problems.id, problemId));
  if (derived.problemVerdict !== currentVerdict) {
    await enqueueEvent(
      "ProblemVerdictChanged",
      {
        problemId,
        previousVerdict: currentVerdict,
        problemVerdict: derived.problemVerdict,
        verdictBasis: derived.verdictBasis,
        trigger: options.trigger ?? "clause-recompute",
      },
      current[0].tenantId ?? null,
      tx,
    );
  }
}

/**
 * Re-derive the verdict of every problem with a clause bound to one of these
 * claims. A claim no clause names cannot move a verdict, so this is a no-op —
 * and writes nothing — for the overwhelming majority of claim mutations.
 */
export async function recomputeVerdictsForClaims(claimIds: readonly string[], tx: any = currentDb()): Promise<void> {
  const ids = [...new Set(claimIds.filter((id) => typeof id === "string" && id.length > 0))];
  if (ids.length === 0) return;
  const rows = (await ANY(tx.select({ problemId: clauses.problemId }).from(clauses)).where(
    inArray(clauses.claimId, ids),
  )) as Array<{ problemId: string }>;
  for (const problemId of new Set(rows.map((r) => r.problemId))) {
    await recomputeProblemVerdict(problemId, tx, { trigger: "claim-recompute", onlyIfChanged: true });
  }
}
