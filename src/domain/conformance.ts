// The conformance derivation — ADR-0026 (A4).
//
// Every FRAME law in this system is enforced on the way IN, at a gate in the
// HTTP write path. Nothing has ever asked the opposite question: **given what
// is stored right now, does the record still support what the rows claim?**
//
// That question has four distinct answers today, and all four are states the
// API reports as fact:
//
//   * a gate added after a row was written (ADR-0021's mandatory session was
//     additive and deliberately NOT backfilled — inventing provenance for
//     historical rows would have been worse than admitting the gap);
//   * a bug that has since been fixed, whose rows survive the fix;
//   * a sweep that demoted a premise in one problem while a dependent claim in
//     another was never re-derived;
//   * a writer with a direct database connection, against which the HTTP gates
//     are not a control at all.
//
// This module is PURE. It takes the record as data and returns divergences —
// no database, no transaction, no I/O. It is shaped like `planSweepDemotions`,
// which is already a pure planner that a route executes, for the same reason:
// the hard part is decidable on a hand-built record and must be testable
// without standing up Postgres.
//
// **It shares its predicates with the gates rather than restating them.**
// `assertClaimEvidenceConsistency`, `assertClaimVerificationConsistency`,
// `assertClaimDagAcyclic`, `meetsMinStrength`, `quarantinedMembers` and
// `undisposedMembers` are the same functions `crud/factory.ts` calls on the
// write path. A detector that restated its gate's logic would drift from it,
// and a detector that disagrees with its gate is worse than no detector: it
// either cries wolf on legal rows or blesses illegal ones (risk R-2).
//
// Every divergence is keyed by A1's `LawId`, so a finding, a refusal and a
// metric all name the same rule.

import {
  assertClaimDagAcyclic,
  assertClaimEvidenceConsistency,
  assertClaimVerificationConsistency,
  meetsMinStrength,
  quarantinedMembers,
  undisposedMembers,
} from "./frame-core.js";
import type { LawId } from "./laws.js";

export interface ConformanceClaim {
  readonly id: string;
  readonly qualityStatus: string;
  readonly lifecyclePhase?: string | null;
  readonly quarantined?: boolean | null;
  /** ADR-0011: the strength floor this claim declares for its own support. */
  readonly minStrength?: string | null;
}

export interface ConformanceEvidence {
  readonly id: string;
  readonly claimId: string;
  readonly evidenceType?: string | null;
  readonly strength?: string | null;
  readonly lifecycle?: string | null;
  readonly supports?: boolean | null;
}

export interface ConformanceVerification {
  readonly id: string;
  readonly claimId: string;
  readonly result: boolean;
}

export interface ConformanceRelationship {
  readonly id: string;
  readonly fromClaimId: string;
  readonly toClaimId: string;
  readonly type: string;
  /**
   * ADR-0021 stamps the acting session on `depends_on` edges too.
   *
   * `null` means the loader read the column and it was empty — a real
   * divergence. `undefined` means the caller did not supply the column at all,
   * and the session clause is skipped for that edge. A5's loader always
   * supplies it; the distinction exists so a hand-built fixture can exercise
   * one clause without silently asserting another.
   */
  readonly frameSessionId?: string | null;
}

export interface ConformanceJustificationSet {
  readonly id: string;
  readonly claimId: string;
  readonly members: readonly string[];
  readonly frameSessionId?: string | null;
}

export interface ConformanceAssessment {
  readonly id: string;
  readonly frameSessionId: string;
  readonly claimId: string;
  readonly disposition: string;
}

export interface ConformanceRecord {
  readonly claims: readonly ConformanceClaim[];
  readonly evidence: readonly ConformanceEvidence[];
  readonly verifications: readonly ConformanceVerification[];
  readonly relationships: readonly ConformanceRelationship[];
  readonly justificationSets: readonly ConformanceJustificationSet[];
  readonly sessionAssessments: readonly ConformanceAssessment[];
}

export interface ConformanceFinding {
  /** A1's registry id. A finding, a refusal and a metric name the same rule. */
  readonly law: LawId;
  /** The `violations[].rule` the matching gate emits. Declared on the law. */
  readonly rule: string;
  readonly subjectType: "claim" | "justificationSet" | "claimRelationship";
  readonly subjectId: string;
  /**
   * The claim a reconciliation run can ACT on, which is not always the subject.
   *
   * For a claim-subject finding it is the subject itself. For a structural one
   * it is the claim the broken structure holds UP — a justification set's
   * `claimId`, or a `depends_on` edge's `fromClaimId`, because the edge
   * `from -> to` makes `to` a premise OF `from` and it is `from` whose support
   * is defective.
   *
   * `null` for a CYCLE, deliberately: every member is equally implicated.
   * Picking one to demote would be arbitrary, and demoting all of them could
   * empty a problem over one bad edge. A cycle is reported and repaired by hand.
   *
   * Computed here rather than by the consumer so reconciliation cannot disagree
   * with the derivation that produced the finding.
   */
  readonly affectedClaimId: string | null;
  /** Human-readable, and specific enough to act on without re-deriving. */
  readonly detail: string;
  /**
   * The stored value that disagrees with the record — what a reconciliation
   * run would demote FROM, and what an operator reads to judge the call.
   */
  readonly observed: string | null;
}

/**
 * The laws this derivation decides.
 *
 * Published so that "not reported" is readable as *unchecked* rather than
 * *clean*. A6 reports the complement — the registry minus this list — because a
 * report saying "no divergence found" while silently omitting nine laws nobody
 * checks is the same lie this plan exists to remove, in a nicer format.
 *
 * The nine laws NOT here are not decidable from the record alone: they govern
 * the legality of a TRANSITION (ADR-0003), the shape of a single write
 * (falsifier admission, evidence-void notes), or a value derived from rows this
 * derivation does not load (problem verdict, obstruction triage).
 */
export const DETECTED_LAWS: readonly LawId[] = [
  "C2",
  "C5",
  "VISION:methodic-doubt",
  "VISION:contradiction",
  "ADR-0011:evidence-lifecycle",
  "ADR-0011:evidence-strength",
];

/** Statuses that assert the record supports them, and so can diverge from it. */
const PROVED = new Set(["VRF", "DRV"]);

function byClaim<T extends { claimId: string }>(rows: readonly T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.claimId);
    if (list) list.push(row);
    else map.set(row.claimId, [row]);
  }
  return map;
}

/**
 * Every place where stored state disagrees with what the record supports.
 *
 * Pure: the record is never mutated, and the same record always derives the
 * same findings in the same order — a reconciliation run diffs against the
 * previous one, and nondeterministic ordering would make every run look like it
 * had found something new.
 */
export function deriveConformance(record: ConformanceRecord): ConformanceFinding[] {
  const findings: ConformanceFinding[] = [];
  const evidenceByClaim = byClaim(record.evidence);
  const verificationsByClaim = byClaim(record.verifications);

  // ── C2 · a proved status with no record behind it ────────────────────────
  //
  // Read through the gate's own predicates, so "what counts as qualifying
  // evidence" has exactly one definition in this codebase.
  for (const claim of record.claims) {
    const evidence = evidenceByClaim.get(claim.id) ?? [];
    const admissibleTypes = evidence
      .filter((e) => e.evidenceType != null)
      .map((e) => ({ evidenceType: e.evidenceType as never }));

    const evidenceErrors = assertClaimEvidenceConsistency(
      { qualityStatus: claim.qualityStatus as never },
      admissibleTypes,
    );
    if (evidenceErrors.length > 0) {
      findings.push({
        law: "C2",
        rule: "claim-evidence-law",
        subjectType: "claim",
        subjectId: claim.id,
        affectedClaimId: claim.id,
        detail: `stored ${claim.qualityStatus}, but the record does not support it: ${evidenceErrors.join("; ")}`,
        observed: claim.qualityStatus,
      });
      continue; // Evidence is the prerequisite; reporting both halves is noise.
    }

    const verificationErrors = assertClaimVerificationConsistency(
      { qualityStatus: claim.qualityStatus as never },
      (verificationsByClaim.get(claim.id) ?? []).map((v) => ({ result: v.result === true })),
    );
    if (verificationErrors.length > 0) {
      findings.push({
        law: "C2",
        rule: "claim-verification-record",
        subjectType: "claim",
        subjectId: claim.id,
        affectedClaimId: claim.id,
        detail: `stored ${claim.qualityStatus}, but ${verificationErrors.join("; ")}`,
        observed: claim.qualityStatus,
      });
      continue;
    }

    // ── ADR-0011 · support that stopped supporting ──────────────────────────
    //
    // Only for a claim that HAD support and lost it. Zero evidence rows is C2's
    // case, already reported above; double-reporting it would make both laws'
    // counts meaningless.
    if (PROVED.has(claim.qualityStatus)) {
      const voided = evidence.filter((e) => e.lifecycle === "voided");
      const validSupport = evidence.filter((e) => e.supports === true && e.lifecycle !== "voided");
      if (voided.length > 0 && validSupport.length === 0) {
        findings.push({
          law: "ADR-0011:evidence-lifecycle",
          rule: "evidence-void-terminal",
          subjectType: "claim",
          subjectId: claim.id,
          affectedClaimId: claim.id,
          detail:
            `stored ${claim.qualityStatus}, but every supporting evidence row is voided ` +
            `(${voided.map((e) => e.id).sort().join(", ")}) — voiding is terminal, so this claim has no admissible support left`,
          observed: claim.qualityStatus,
        });
      }
    }

    if (!meetsMinStrength(evidence, claim.minStrength)) {
      findings.push({
        law: "ADR-0011:evidence-strength",
        rule: "min-strength-not-met",
        subjectType: "claim",
        subjectId: claim.id,
        affectedClaimId: claim.id,
        detail:
          `this claim declares minStrength '${claim.minStrength}' and its best valid supporting ` +
          `evidence does not meet it`,
        observed: claim.qualityStatus,
      });
    }
  }

  // ── C5 · support that closes a loop ──────────────────────────────────────
  //
  // Two paths, because ADR-0012 makes justification disjunctive: explicit sets
  // OVERRIDE the implicit set derived from depends_on edges. A ledger can
  // therefore close a loop with no cyclic relationship row at all, and a
  // detector that only walked relationships would report it clean.
  const dagCycles = assertClaimDagAcyclic(
    record.relationships.map((r) => ({
      fromClaimId: r.fromClaimId,
      toClaimId: r.toClaimId,
      type: r.type as never,
    })),
  );
  for (const cycle of dagCycles) {
    findings.push({
      law: "C5",
      rule: "claim-dag-acyclic",
      subjectType: "claimRelationship",
      subjectId: cycle.replace(/^cycle through /, ""),
      affectedClaimId: null,
      detail: `support is circular: ${cycle}`,
      observed: null,
    });
  }

  const setCycles = assertClaimDagAcyclic(
    record.justificationSets.flatMap((set) =>
      set.members.map((member) => ({
        fromClaimId: set.claimId,
        toClaimId: member,
        type: "depends_on" as never,
      })),
    ),
  );
  for (const cycle of setCycles) {
    findings.push({
      law: "C5",
      rule: "justification-acyclic",
      subjectType: "justificationSet",
      subjectId: cycle.replace(/^cycle through /, ""),
      affectedClaimId: null,
      detail: `justification is circular: ${cycle}`,
      observed: null,
    });
  }

  // ── The premise gates, read back ─────────────────────────────────────────
  //
  // A justification set and a depends_on edge are the same act (ADR-0012), so
  // both are read. The quarantine clause covers both; the session clause covers
  // explicit sets, and only those edges whose session column was actually
  // loaded and found empty.
  const premiseHolders: Array<{
    subjectType: "justificationSet" | "claimRelationship";
    id: string;
    members: readonly string[];
    frameSessionId: string | null | undefined;
    sessionKnown: boolean;
    /** The claim this structure holds up — what A5 acts on. */
    holds: string;
  }> = [
    ...record.justificationSets.map((set) => ({
      subjectType: "justificationSet" as const,
      id: set.id,
      members: set.members,
      frameSessionId: set.frameSessionId,
      sessionKnown: true,
      holds: set.claimId,
    })),
    ...record.relationships
      .filter((rel) => rel.type === "depends_on")
      .map((rel) => ({
        subjectType: "claimRelationship" as const,
        id: rel.id,
        members: [rel.toClaimId],
        frameSessionId: rel.frameSessionId,
        sessionKnown: rel.frameSessionId !== undefined,
        holds: rel.fromClaimId,
      })),
  ];

  for (const holder of premiseHolders) {
    const quarantined = quarantinedMembers(holder.members, record.claims);
    if (quarantined.length > 0) {
      findings.push({
        law: "VISION:contradiction",
        rule: "conflict-quarantine",
        subjectType: holder.subjectType,
        subjectId: holder.id,
        affectedClaimId: holder.holds,
        detail:
          `these premises are quarantined by an unresolved conflict and cannot hold anything up: ` +
          `${quarantined.join(", ")}`,
        observed: null,
      });
    }

    if (!holder.sessionKnown) continue;
    if (holder.frameSessionId == null || String(holder.frameSessionId).length === 0) {
      findings.push({
        law: "VISION:methodic-doubt",
        rule: "session-required",
        subjectType: holder.subjectType,
        subjectId: holder.id,
        affectedClaimId: holder.holds,
        detail:
          "this row leans on a premise without naming the acting session — an undeclared session " +
          "is an undisposed premise (ADR-0021; the column was added nullable with no backfill, so " +
          "pre-ADR-0021 rows look exactly like this)",
        observed: null,
      });
      continue;
    }
    const undisposed = undisposedMembers(
      holder.members,
      holder.frameSessionId,
      record.sessionAssessments,
    );
    if (undisposed.length > 0) {
      findings.push({
        law: "VISION:methodic-doubt",
        rule: "use-forces-disposition",
        subjectType: holder.subjectType,
        subjectId: holder.id,
        affectedClaimId: holder.holds,
        detail:
          `these premises are not 'accepted' in session ${holder.frameSessionId} and may not be ` +
          `leaned on: ${undisposed.join(", ")}`,
        observed: null,
      });
    }
  }

  return findings;
}
