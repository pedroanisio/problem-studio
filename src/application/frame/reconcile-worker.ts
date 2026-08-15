// The scheduled reconciliation worker — ADR-0030 (A10).
//
// `FRAME-VISION.md` says the system *"periodically revalidates broadly."* It did
// not. Both the sweep and reconciliation are ENDPOINTS: nobody runs unless a
// caller asks. So the window between a bypass being written and anybody noticing
// was unbounded, and everything A4–A9 built was armed only for whoever
// remembered to pull the trigger.
//
// Four properties, each guarding a way an unattended process becomes worse than
// none:
//
//   1. **Off by default.** A background process that mutates a ledger is not
//      something a deployment should acquire by upgrading.
//   2. **Bounded, and honest about the bound.** A tick that reconciles every
//      problem in a large tenant is a self-inflicted outage. It runs under a
//      budget, takes the STALEST problems first so nothing starves, and reports
//      what it did not reach — a silent cap reads as full coverage.
//   3. **Observable.** An unattended process that is not instrumented is an
//      unobservable one: the exact defect A2 exists to remove, reintroduced by a
//      timer.
//   4. **It cannot escalate.** The worker inherits the route's posture rules
//      exactly — report-only unless the operator set RECONCILE_ENFORCE_ENABLED.
//      If a timer could enforce where a request could not, that switch would be
//      a fiction.
//
// Precedent: `src/generated/webhooks/worker.ts` — an unref'd `setInterval`, an
// idempotent start, an exported tick the tests drive directly rather than
// waiting on wall-clock time.

import { withTenant } from "../../generated/db.js";
import { currentDb } from "../../generated/db.js";
import { problems } from "../../generated/db/schema.js";
import { metrics, log } from "../../generated/middleware/observability.js";
import { enforcementEnabled, runReconciliation, type ReconcileRunSummary } from "./reconcile.js";
import { ANY } from "../route-helpers.js";

/** Enabling the worker is an OPERATOR decision, never a default. */
export function workerEnabled(): boolean {
  const raw = process.env.RECONCILE_WORKER_ENABLED;
  return raw === "1" || raw === "true";
}

function configuredBudget(): number {
  const raw = Number(process.env.RECONCILE_WORKER_BUDGET);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 10;
}

export interface TickSummary {
  /** Problems actually reconciled this tick. */
  readonly problems: number;
  /** Problems that were due and the budget did not reach. Never hidden. */
  readonly skipped: number;
  readonly findings: number;
  readonly acted: number;
  readonly durationMs: number;
  /** Exactly which problems ran, so a caller can prove rotation. */
  readonly problemIds: readonly string[];
}

const EMPTY: TickSummary = {
  problems: 0,
  skipped: 0,
  findings: 0,
  acted: 0,
  durationMs: 0,
  problemIds: [],
};

/**
 * One pass: reconcile the stalest problems, up to the budget.
 *
 * Exported so tests drive it directly instead of waiting on a timer, and so an
 * operator can trigger a pass from a script without enabling the loop.
 *
 * **Never throws.** A worker that throws inside `setInterval` either takes the
 * process down or — worse — dies quietly and stops running, which is the failure
 * mode where the ledger silently stops being checked and the metrics keep
 * reporting whatever they last reported.
 */
export async function reconcileTick(options: { budget?: number } = {}): Promise<TickSummary> {
  const started = Date.now();
  const runs = metrics.counter(
    "frame_reconcile_worker_runs_total",
    "Scheduled reconciliation ticks, by outcome (ADR-0030).",
  );

  try {
    const budget = options.budget ?? configuredBudget();
    if (!Number.isFinite(budget) || budget <= 0) {
      throw new Error(`reconcile worker budget must be a positive integer, received ${String(budget)}`);
    }

    // Grouped by tenant, because every read and write below runs inside that
    // tenant's transaction context — the worker has no request to inherit one
    // from, and a pass that ignored tenancy would be the widest RLS hole in the
    // system.
    const due = await listDueProblems(budget);

    let findings = 0;
    let acted = 0;
    const problemIds: string[] = [];

    for (const row of due.problems) {
      const summary = await reconcileOne(row.tenantId, row.id);
      if (summary === null) continue;
      findings += summary.divergent;
      acted += summary.acted;
      problemIds.push(row.id);
    }

    const durationMs = Date.now() - started;
    metrics
      .histogram(
        "frame_reconcile_worker_duration_seconds",
        "Wall-clock duration of a scheduled reconciliation tick (ADR-0030).",
      )
      .observe(durationMs / 1000);
    runs.inc({ outcome: "ok" });
    log.info(
      {
        event: "reconcile.tick",
        problems: problemIds.length,
        skipped: due.skipped,
        findings,
        acted,
        durationMs,
      },
      "reconcile.tick",
    );

    return { problems: problemIds.length, skipped: due.skipped, findings, acted, durationMs, problemIds };
  } catch (err) {
    runs.inc({ outcome: "error" });
    log.error(
      { event: "reconcile.tick.failed", err: err instanceof Error ? err.message : String(err), cause: String((err as any)?.cause ?? "") },
      "reconcile.tick failed",
    );
    return { ...EMPTY, durationMs: Date.now() - started };
  }
}

/**
 * A round-robin cursor over problem ids.
 *
 * Rotation matters: a budget smaller than the problem count means that without
 * one, the same few problems are checked forever and the rest are never looked
 * at — a scheduler guaranteeing coverage of a subset and silence everywhere
 * else, which is worse than no scheduler because it reads as coverage.
 *
 * Deliberately IN MEMORY rather than a `problems.reconciled_at` column. The
 * column was built, and then removed: it bought a migration, a server-set field
 * on a public resource, and a divergence between the pg-mem harness and Postgres
 * — for one ordering concern that a cursor answers exactly. The cost is stated
 * rather than hidden: **a restart resumes from the beginning of the cycle**, so
 * coverage over successive ticks is still complete, it simply is not resumed
 * mid-cycle. For a background sweeper whose whole job is eventual coverage, that
 * is the right trade; for anything that needed a durable per-problem timestamp,
 * it would not be.
 */
let __cursor = "";

/** Reset the rotation. Test-only; a fresh process starts here anyway. */
export function __resetReconcileCursor(): void {
  __cursor = "";
}

/**
 * The next slice of problems, and how many were left behind.
 *
 * The skipped count is the honest half: a budget that silently truncates reads
 * as full coverage, which is the failure this whole plan exists to remove.
 */
async function listDueProblems(
  budget: number,
): Promise<{ problems: Array<{ id: string; tenantId: string }>; skipped: number }> {
  // Read across tenants as ops_admin, the posture the outbox relay uses: the
  // worker is infrastructure, not any tenant's agent.
  return withTenant("", "ops_admin", async () => {
    const db = ANY(currentDb());
    const rows = (await db
      .select({ id: problems.id, tenantId: problems.tenantId })
      .from(problems)) as Array<{ id: string; tenantId: string }>;
    if (rows.length === 0) return { problems: [], skipped: 0 };

    const ordered = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const start = ordered.findIndex((r) => r.id > __cursor);
    const from = start === -1 ? 0 : start;
    // Wraps, so the tail of the list is reached rather than starved by a budget
    // that never gets past the head.
    const slice = [...ordered.slice(from), ...ordered.slice(0, from)].slice(0, budget);
    __cursor = slice.length > 0 ? slice[slice.length - 1]!.id : "";
    return { problems: slice, skipped: Math.max(0, ordered.length - slice.length) };
  });
}

/** Reconcile one problem inside its own tenant context. Never throws. */
async function reconcileOne(tenantId: string, problemId: string): Promise<ReconcileRunSummary | null> {
  try {
    return await withTenant(tenantId, "ops_admin", async () => {
      // Posture is NOT the worker's to decide. It reads the same operator
      // switch the route enforces, so a timer can never act where a request
      // could not.
      return runReconciliation(problemId, tenantId, enforcementEnabled() ? "enforce" : "report");
    });
  } catch (err) {
    log.error(
      {
        event: "reconcile.tick.problem_failed",
        problemId,
        err: err instanceof Error ? err.message : String(err),
      },
      "reconcile.tick problem failed",
    );
    // One bad problem must not stop the pass. A worker that aborts the whole
    // tick on the first failure checks nothing after it, forever.
    return null;
  }
}

let __timer: ReturnType<typeof setInterval> | null = null;

/**
 * Start the polling loop. Idempotent; the timer is unref'd so it never holds the
 * process open. Does nothing unless the operator enabled the worker.
 */
export async function startReconcileWorker(
  intervalMs = Number(process.env.RECONCILE_WORKER_INTERVAL_MS || 900_000),
): Promise<void> {
  if (!workerEnabled()) return;
  if (__timer) return;
  __timer = setInterval(() => {
    void reconcileTick();
  }, intervalMs);
  if (typeof __timer.unref === "function") __timer.unref();
  log.info({ intervalMs, budget: configuredBudget() }, "reconcile worker started");
}

/** Stop the loop. Safe when nothing is running (tests, graceful shutdown). */
export function stopReconcileWorker(): void {
  if (__timer) {
    clearInterval(__timer);
    __timer = null;
  }
}
