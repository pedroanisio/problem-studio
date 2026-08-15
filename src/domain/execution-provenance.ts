// Execution provenance — ADR-0033.
//
// FRAME-VISION §Preserve Everything That Matters commits to keeping "every
// execution", and states the objective as preserving "not merely the
// conclusion, but the PATH that produced the conclusion".
//
// The schema nearly delivered that. `trial_artifacts` binds an execution to its
// outputs (content, bundle digest, manifest root); claims bind to evidence. The
// join was missing in exactly one place: **evidence had no link to the execution
// that produced it.** Thirteen `E:CMP` rows behind one trial and thirteen
// assertions typed by hand were the same shape in the database, and no query
// could separate them. That was not a gate failing — there was no gate, and
// nothing to build one from.
//
// The second half is §Verifiers are claims too:
//
//   "canaries in both directions — accept known-good inputs, reject known-bad
//    ones … a verifier without a canary battery is itself an `open` claim, and
//    everything it 'proves' inherits that."
//
// Nothing recorded a battery, so `checked` evidence was admitted on the strength
// of its TYPE LABEL: the grade asserts a KIND of work, never an INSTANCE of
// validated work.
//
// ── WHY THESE REPORT AND DO NOT GATE ────────────────────────────────────────
//
// Both are lints. That is the vision's own discipline — "the discipline
// distinguishes what it can make unrepresentable from what it can only make
// reviewable" — and it is the correct severity for two specific reasons:
//
//   * Back-dated evidence, imports, hand derivations and pinned citations
//     legitimately have no execution. A gate would refuse them.
//   * Implementing the vision's INHERITANCE rule (a battery-less verifier makes
//     everything it proved `open`) is a gate that needs the data to exist first.
//     Shipping it today would make every trial ever recorded retroactively
//     unsupported, which is a migration disguised as a principle.
//
// Record now, measure, and decide the gate once real runs populate the field.

/** A single canary: one known input, one expected verdict, one outcome. */
export interface Canary {
  readonly name: string;
  /** `accept` = a known-GOOD input the verifier must admit.
   *  `reject` = a known-BAD input it must refuse. */
  readonly direction: "accept" | "reject";
  readonly passed: boolean;
}

export type CanaryStatus = "complete" | "absent" | "incomplete" | "failing";

/**
 * Evidence types that assert a machine actually ran.
 *
 * Deliberately narrow. `E:CMP` (computation) and `E:ENM` (enumeration) are
 * unambiguously executions. `E:PRF` may be a derivation checked line by line,
 * `E:WIT` a witness exhibited by hand, `E:REF`/`E:RCL` citations, `E:AUT`
 * authority — a wider set would report legitimate evidence as unlinked and
 * train its reader to ignore the lint, which is the failure mode of every lint
 * that cries wolf.
 */
export const EXECUTION_BACKED_EVIDENCE: ReadonlySet<string> = new Set(["E:CMP", "E:ENM"]);

interface EvidenceRow {
  readonly id: string;
  readonly evidenceType?: string | null;
  readonly trialId?: string | null;
  readonly lifecycle?: string | null;
}

/**
 * Execution-backed evidence that names no execution, sorted.
 *
 * Sorted because a sweep report is read against the previous one; unstable
 * ordering makes every run look like it found something new.
 *
 * Voided rows are excluded: ADR-0011 makes voiding terminal, so such a row is
 * already not support, and reporting it here would count one claim's problem
 * under two lints.
 */
export function unlinkedExecutionEvidence(rows: readonly EvidenceRow[]): string[] {
  return rows
    .filter(
      (row) =>
        row.lifecycle !== "voided" &&
        row.evidenceType != null &&
        EXECUTION_BACKED_EVIDENCE.has(row.evidenceType) &&
        (row.trialId == null || String(row.trialId).length === 0),
    )
    .map((row) => String(row.id))
    .sort();
}

/** Is this value shaped like a canary? `canaries` is jsonb — assume nothing. */
function isCanary(value: unknown): value is Canary {
  if (value === null || typeof value !== "object") return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.name === "string" &&
    (c.direction === "accept" || c.direction === "reject") &&
    typeof c.passed === "boolean"
  );
}

/**
 * The status of one verifier's battery.
 *
 * `failing` outranks `incomplete` deliberately: when a battery is one-way AND
 * got a known answer wrong, the wrong answer is the louder fact. A reader needs
 * to know the verifier is broken before being told the battery is thin.
 *
 * Repetition does not help — five accept-canaries are still one direction.
 * FRAME-VISION §Evidence has strength: "strength never increases by repetition,
 * restatement, or consensus." The same holds of a battery.
 */
export function canaryBatteryStatus(canaries: unknown): CanaryStatus {
  if (!Array.isArray(canaries)) return "absent";
  const valid = canaries.filter(isCanary);
  if (valid.length === 0) return "absent";
  if (valid.some((c) => !c.passed)) return "failing";
  const accepts = valid.some((c) => c.direction === "accept");
  const rejects = valid.some((c) => c.direction === "reject");
  return accepts && rejects ? "complete" : "incomplete";
}

interface TrialRow {
  readonly id: string;
  readonly canaries?: unknown;
}

/**
 * Trials partitioned by the state of their verifier's battery.
 *
 * A `complete` battery is reported nowhere — the lint names only what a reader
 * should look at, which is what keeps it worth reading.
 */
export function canaryLint(trials: readonly TrialRow[]): {
  absent: string[];
  incomplete: string[];
  failing: string[];
} {
  const out = { absent: [] as string[], incomplete: [] as string[], failing: [] as string[] };
  for (const trial of trials) {
    const status = canaryBatteryStatus(trial.canaries);
    if (status !== "complete") out[status].push(String(trial.id));
  }
  out.absent.sort();
  out.incomplete.sort();
  out.failing.sort();
  return out;
}
