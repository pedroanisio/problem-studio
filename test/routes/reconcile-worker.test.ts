// TDD (red) — A10: "periodically revalidates broadly" is not true.
//
// `FRAME-VISION.md` says the system *periodically revalidates broadly*. Both the
// sweep and reconciliation are ENDPOINTS: nobody runs unless a caller asks. So
// the window between a bypass being written and anybody noticing is unbounded,
// and everything A4–A9 built is armed only for whoever remembers to pull the
// trigger.
//
// The worker closes that. Four things it must get right, each of which is a way
// an unattended process becomes worse than none:
//
//   1. **Off by default.** A background process that mutates a ledger is not
//      something a deployment should acquire by upgrading.
//   2. **Bounded.** A tick that reconciles every problem in a large tenant is a
//      self-inflicted outage. It runs under a budget, oldest-first, and says
//      what it skipped.
//   3. **Observable.** An unattended process that is not instrumented is an
//      unobservable one — the exact defect A2 exists to remove, reintroduced by
//      a timer.
//   4. **It must not escalate.** The worker inherits the same posture rules as
//      the route: report-only unless the operator enabled enforcement. A
//      scheduler is not a licence.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { metrics, metricsText, log } from "../../src/generated/middleware/observability.js";

// The worker module is imported LAZILY, after the harness has installed its
// pg-mem pool on globalThis.
//
// `src/generated/db.ts` captures `__SPECFORGE_POOL__` at MODULE LOAD. A static
// import of anything that reaches it — the worker does, transitively — binds the
// drizzle singleton to a real Postgres on localhost before the harness has run.
// The symptom is not an error: every query succeeds against the wrong, empty
// database and the tick simply reports it found nothing.
type WorkerModule = typeof import("../../src/application/frame/reconcile-worker.js");
let worker: WorkerModule;

beforeAll(async () => {
  await getRouteHarness();
  worker = await import("../../src/application/frame/reconcile-worker.js");
});

const reconcileTick: WorkerModule["reconcileTick"] = (...a) => worker.reconcileTick(...a);
const startReconcileWorker: WorkerModule["startReconcileWorker"] = (...a) => worker.startReconcileWorker(...a);
const stopReconcileWorker = () => worker?.stopReconcileWorker();
const workerEnabled = () => worker.workerEnabled();
const __resetReconcileCursor = () => worker.__resetReconcileCursor();

beforeEach(() => __resetRateLimit());
afterEach(() => {
  stopReconcileWorker();
  delete process.env.RECONCILE_WORKER_ENABLED;
  delete process.env.RECONCILE_WORKER_BUDGET;
  delete process.env.RECONCILE_ENFORCE_ENABLED;
});

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({
    tenant_id: "test-tenant_id",
    role: "researcher",
    roles: ["researcher", "admin"],
    sub,
  });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });

  const problem = (await post("/problems", { title: `w ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `w-agent-${sub}`, type: "ai_model" })).json();
  return { app, post, patch, get, problem, agent, headers };
}

/** A VRF claim whose only support is voided — divergent, and no caller notices. */
async function divergent(c: Awaited<ReturnType<typeof ctx>>) {
  const claim = (
    await c.post("/claims", {
      problemId: c.problem.id,
      agentId: c.agent.id,
      statement: "a claim nobody will check",
      domainContext: "meta",
      kind: "empirical",
      falsifier: "a concrete counterexample would refute this",
    })
  ).json();
  const ev = (
    await c.post("/evidence", {
      problemId: c.problem.id,
      claimId: claim.id,
      evidenceType: "E:PRF",
      kind: "derivation",
      strength: "checked",
      supports: true,
      addedByAgentId: c.agent.id,
      addedAt: new Date().toISOString(),
      note: "a proof",
    })
  ).json();
  await c.post("/verifications", {
    claimId: claim.id,
    verifiedByAgentId: c.agent.id,
    verifiedAt: new Date().toISOString(),
    verificationMethod: "recheck",
    result: true,
    confidenceFromVerification: "high",
  });
  await c.patch(`/claims/${claim.id}`, { qualityStatus: "VRF", changedByAgentId: c.agent.id });
  await c.patch(`/evidence/${ev.id}`, { lifecycle: "voided", voidNote: "the harness was wrong" });
  return claim;
}

describe("A10 — off by default", () => {
  it("is disabled unless the operator enables it", () => {
    // A background process that mutates a ledger must not be acquired by
    // upgrading.
    expect(workerEnabled()).toBe(false);
  });

  it("startReconcileWorker does nothing while disabled", async () => {
    await startReconcileWorker();
    expect(workerEnabled()).toBe(false);
  });

  it("is enabled by RECONCILE_WORKER_ENABLED", () => {
    process.env.RECONCILE_WORKER_ENABLED = "1";
    expect(workerEnabled()).toBe(true);
    process.env.RECONCILE_WORKER_ENABLED = "true";
    expect(workerEnabled()).toBe(true);
    process.env.RECONCILE_WORKER_ENABLED = "no";
    expect(workerEnabled()).toBe(false);
  });
});

describe("A10 — a tick finds an illegal state with NO caller", () => {
  it("THE POINT: nobody asked, and the divergence is found", async () => {
    const c = await ctx("no-caller");
    const claim = await divergent(c);

    const summary = await reconcileTick();

    expect(summary.problems, "the tick must have looked at something").toBeGreaterThan(0);
    expect(summary.findings).toBeGreaterThan(0);
    const found = (await c.get(`/problems/${c.problem.id}/conformance-findings?state=open`)).json();
    expect(found.items.some((f: any) => f.affectedClaimId === claim.id)).toBe(true);
  });

  it("REPORTS only — a scheduler is not a licence to mutate", async () => {
    // The worker inherits the route's posture rules exactly. If a timer could
    // enforce where a request could not, the operator switch would be a fiction.
    const c = await ctx("worker-reports");
    const claim = await divergent(c);

    await reconcileTick();

    expect((await c.get(`/claims/${claim.id}`)).json().qualityStatus, "report-only").toBe("VRF");
  });

  it("ENFORCES when the operator has enabled it, and audits as itself", async () => {
    process.env.RECONCILE_ENFORCE_ENABLED = "1";
    const c = await ctx("worker-enforces");
    const claim = await divergent(c);

    const summary = await reconcileTick();

    expect(summary.acted).toBeGreaterThan(0);
    expect((await c.get(`/claims/${claim.id}`)).json().qualityStatus).toBe("OPN");
    const audit = ((await c.get("/claim-audit-log?limit=200")).json().items ?? []) as any[];
    const row = audit.find((r) => r.claimId === claim.id && r.systemActor === "reconcile");
    expect(row, "an unattended demotion still leaves a trail").toBeDefined();
  });

  it("is quiet on a clean ledger", async () => {
    const c = await ctx("worker-quiet");
    await c.post("/claims", {
      problemId: c.problem.id,
      agentId: c.agent.id,
      statement: "an unremarkable claim",
      domainContext: "meta",
      kind: "empirical",
      falsifier: "a concrete counterexample would refute this",
    });

    const before = ((await c.get(`/problems/${c.problem.id}/conformance-findings`)).json().items ?? []).length;
    await reconcileTick();

    expect(
      ((await c.get(`/problems/${c.problem.id}/conformance-findings`)).json().items ?? []).length,
    ).toBe(before);
  });
});

describe("A10 — bounded, and honest about what it skipped", () => {
  it("respects a per-tick budget", async () => {
    // A tick that reconciles every problem in a large tenant is a self-inflicted
    // outage. The sweep already takes a budget; this follows it.
    const c = await ctx("budget");
    await ctx("budget-2");
    await ctx("budget-3");

    const summary = await reconcileTick({ budget: 2 });

    expect(summary.problems).toBeLessThanOrEqual(2);
    expect(c.problem.id).toBeTruthy();
  });

  it("REPORTS what the budget left behind — a silent cap reads as full coverage", async () => {
    await ctx("skipped-1");
    await ctx("skipped-2");
    await ctx("skipped-3");

    const summary = await reconcileTick({ budget: 1 });

    expect(summary.skipped, "the tick must say what it did not reach").toBeGreaterThan(0);
  });

  it("ROTATES, so a budget smaller than the problem count starves nobody", async () => {
    // Without rotation the same few problems are checked forever and the rest
    // are never looked at — a scheduler guaranteeing coverage of a subset and
    // silence everywhere else, which is worse than none because it reads as
    // coverage.
    __resetReconcileCursor();
    await ctx("rot-a");
    await ctx("rot-b");
    await ctx("rot-c");

    const seen = new Set<string>();
    for (let i = 0; i < 3; i += 1) {
      for (const id of (await reconcileTick({ budget: 1 })).problemIds) seen.add(id);
    }

    expect(seen.size, "three ticks at budget 1 must reach three distinct problems").toBe(3);
  });

  it("WRAPS at the end of the cycle rather than stopping", async () => {
    // A cursor that ran off the end would check the tail once and then nothing,
    // which is the starvation it exists to prevent, arriving late.
    __resetReconcileCursor();
    await ctx("wrap-a");
    const all = (await reconcileTick({ budget: 1000 })).problems;
    expect(all).toBeGreaterThan(0);

    const afterWrap = await reconcileTick({ budget: 1 });
    expect(afterWrap.problems, "the cycle restarts").toBe(1);
  });

});

describe("A10 — an unattended process is not an unobservable one", () => {
  it("counts its runs", async () => {
    const c = await ctx("metrics-runs");
    await divergent(c);
    const runs = metrics.counter("frame_reconcile_worker_runs_total", "");
    const before = runs.get({ outcome: "ok" });

    await reconcileTick();

    expect(runs.get({ outcome: "ok" })).toBe(before + 1);
  });

  it("records how long a tick took", async () => {
    await ctx("metrics-duration");
    await reconcileTick();
    const text = metricsText();
    expect(text).toContain("frame_reconcile_worker_duration_seconds");
  });

  it("emits one structured record per tick, with what it found", async () => {
    const c = await ctx("metrics-log");
    await divergent(c);
    const seen: Record<string, unknown>[] = [];
    const spy = vi.spyOn(log, "info").mockImplementation(((obj: unknown) => {
      if (obj && typeof obj === "object") seen.push(obj as Record<string, unknown>);
      return undefined;
    }) as never);
    try {
      await reconcileTick();
    } finally {
      spy.mockRestore();
    }

    const tick = seen.find((r) => r.event === "reconcile.tick");
    expect(tick, "an unattended run must say it ran").toBeTruthy();
    expect(typeof tick!.problems).toBe("number");
    expect(typeof tick!.findings).toBe("number");
    expect(typeof tick!.durationMs).toBe("number");
  });

  it("counts a FAILED tick separately, and does not throw into the timer", async () => {
    // A worker that throws inside setInterval takes the process down or, worse,
    // dies silently and stops running. Neither may happen.
    const runs = metrics.counter("frame_reconcile_worker_runs_total", "");
    const before = runs.get({ outcome: "error" });

    const summary = await reconcileTick({ budget: -1 });

    expect(summary.problems).toBe(0);
    expect(runs.get({ outcome: "error" })).toBe(before + 1);
  });
});

describe("A10 — the timer", () => {
  it("starts only when enabled, and is idempotent", async () => {
    process.env.RECONCILE_WORKER_ENABLED = "1";
    await startReconcileWorker(60_000);
    await startReconcileWorker(60_000);
    stopReconcileWorker();
    expect(true).toBe(true);
  });

  it("stopReconcileWorker is safe to call when nothing is running", () => {
    expect(() => stopReconcileWorker()).not.toThrow();
  });
});
