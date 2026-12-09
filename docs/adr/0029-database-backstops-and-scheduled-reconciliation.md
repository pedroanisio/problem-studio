---
title: "ADR-0029: Database Backstops and Scheduled Reconciliation (v9.6.0)"
status: accepted
date: "2026-08-15"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-15"
---

# ADR-0029: Database Backstops and Scheduled Reconciliation (v9.6.0)

| | |
|---|---|
| **Status** | Accepted — additive |
| **Date** | 2026-08-15 |
| **Scope** | `claims_evidence_backstop` deferred constraint trigger; `src/application/frame/reconcile-worker.ts`; `runReconciliation` extracted from the route |
| **Plan** | [ledger-integrity-plan.md](../history/ledger-integrity-plan.md) steps A9–A10 — **the last two** |
| **Builds on** | [ADR-0027](./0027-reconciliation-and-system-state.md), [ADR-0028](./0028-parity-guard-and-adversarial-bypass.md) |
| **Resolves** | Decision **I2** (backstops on existing deployments); addresses **I5** (retention) |

## 1. Two gaps

**A9 — catching is not preventing.** A8 proved the detector finds a bypass. The
illegal row is still written, lives in the ledger, and is reported as fact until
somebody runs reconciliation. For the rules a database can hold on its own, that
window should not exist at all.

**A10 — "periodically" was not true.** `FRAME-VISION.md` says the system
*"periodically revalidates broadly."* Both the sweep and reconciliation are
**endpoints**: nobody runs unless a caller asks. Everything A4–A9 built was armed
only for whoever remembered to pull the trigger, and the window between a bypass
being written and anyone noticing was unbounded.

## 2. Decision — A9

### 2.1 Strictly weaker than the gate, and that is the design

`claims_evidence_backstop` checks **existence**: a `VRF`/`DRV` claim needs at
least one non-voided supporting evidence row; an `RFT` claim needs a contrary
one. It does not check the evidence **grade** (`E:HEU` passes the trigger and
fails the gate), the strength floor, or the verification record.

Reimplementing that grammar in PL/pgSQL would create a second authority on what
counts as evidence, and the two would drift — the same risk (R-2) the conformance
derivation avoids by calling the gate's own predicates, except here **the drift
would be invisible to TypeScript.** Precedent:
`claims_problem_canonical_hash_uniq`, which `crud/factory.ts` calls "the backstop
in real Postgres" while doing the richer check itself.

### 2.2 Why DEFERRABLE INITIALLY DEFERRED

Every legitimate writer creates the claim **before** its evidence: the demo
cloner does it by FK order (it must — `claims` is a parent of `evidence`), and
the API does it across separate requests. A trigger firing per statement would
refuse the honest path and admit nothing.

Deferred to commit, the check sees the transaction's final state — which is also
the semantically correct reading. **The law is about the state of the ledger, not
the order of the statements that produced it.**

### 2.3 Decision I2 resolved without an operator toggle

The check fires only when `quality_status` is *becoming* one of the gated values
— on `INSERT`, or on an `UPDATE` where the status actually changes. Therefore:

- a deployment holding legacy unsupported rows is **not** blocked from touching
  them (the sweep's dirty-marking, an `updated_at` stamp, a backfill);
- a **correction is never blocked**, because `OPN` needs no evidence — which is
  exactly what reconciliation writes;
- nothing can **newly** become unsupported.

Existing data is grandfathered by construction, so the recommended sequence
(reconcile → clear findings → enable) is still the right operational advice but
is no longer a *precondition*. Both properties are proved against real Postgres.

### 2.4 A9 changed what A8 means

Three of A8's eleven bypasses stopped being writable. Those tests were
**inverted** rather than deleted — a bypass that stopped being possible is the
most valuable thing that file can record, and a regression reopening one would
otherwise look like a passing detector test. A8 now reads as a ledger of what is
*prevented* versus what is only *detected*:

| Divergence | Now |
|---|---|
| `VRF` with no evidence | **prevented** |
| `RFT` with no contrary evidence | **prevented** |
| proved claim whose only support is voided | **prevented** |
| `VRF` with no verification record | detect-only |
| `DRV` on `E:HEU` (wrong grade) | detect-only |
| below the declared strength floor | detect-only |
| cycles, undisposed premises, quarantined premises | detect-only |

## 3. Decision — A10

A `setInterval` worker following `webhooks/worker.ts`: unref'd timer, idempotent
start, an exported `reconcileTick()` the tests drive directly rather than waiting
on wall-clock time.

**`runReconciliation` was extracted from the route** so the worker executes
*exactly* what a caller does. A parallel implementation would drift, and the
drift would be between what a caller sees and what runs unattended — the worst
possible place for it.

Four properties, each guarding a way an unattended process becomes worse than
none:

1. **Off by default** (`RECONCILE_WORKER_ENABLED`). A background process that can
   mutate a ledger is not something a deployment should acquire by upgrading.
2. **Bounded, and honest about the bound.** A budget per tick, and `skipped` is
   reported — a silent cap reads as full coverage.
3. **Observable.** `frame_reconcile_worker_runs_total{outcome}`, a duration
   histogram, and one `reconcile.tick` record per pass. An unattended process
   that is not instrumented is an unobservable one: the defect A2 removed,
   reintroduced by a timer.
4. **It cannot escalate.** The worker reads `RECONCILE_ENFORCE_ENABLED` exactly
   as the route does. If a timer could act where a request could not, that switch
   would be a fiction.

It also **never throws**. A worker that throws inside `setInterval` either takes
the process down or — worse — dies quietly and stops running, which is the
failure mode where the ledger silently stops being checked while the metrics keep
reporting whatever they last reported. A failing tick increments
`{outcome: "error"}`; one failing problem does not abort the pass.

### 3.1 Rotation is in memory, and the cost is stated

Without an ordering, a budget smaller than the problem count means the same few
problems are checked forever and the rest never are — a scheduler guaranteeing
coverage of a subset and silence everywhere else, which is *worse* than none
because it reads as coverage.

A `problems.reconciled_at` column was built for this and then **removed**. It
bought a migration, a server-set field on a public resource, and a divergence
between the pg-mem harness and Postgres — all for one ordering concern that a
round-robin cursor answers exactly.

**The cost, stated rather than hidden: a restart resumes from the beginning of
the cycle.** Coverage over successive ticks is still complete; it simply is not
resumed mid-cycle. For a background sweeper whose job is eventual coverage that
is the right trade. For anything needing a durable per-problem timestamp it would
not be, and the column is the answer if that requirement ever appears.

### 3.2 Decision I5 — retention

I5 asked what stops a scheduled worker writing audit rows forever. Most of the
answer already exists and is worth making explicit:

- **Findings do not accumulate per run.** The partial unique index admits one
  *open* finding per `(problem, law, rule, subject)`, so a report-only tick over
  an unchanged ledger writes **nothing**. Growth is bounded by divergence count,
  not by run count.
- **Audit rows are written only when state actually changes.** A second enforcing
  tick over a repaired problem acts on nothing and writes nothing.

What remains genuinely open is retention of **resolved** findings and of the
audit log over years. That is a policy question, not a design one, and it is
recorded as still open rather than declared solved.

## 4. Alternatives rejected

| Alternative | Why not |
|---|---|
| A CHECK constraint | Cannot read another table; evidence lives in `evidence` |
| An immediate (non-deferred) trigger | Refuses the honest path — every writer creates the claim first |
| Reimplement the evidence grammar in PL/pgSQL | Two authorities that drift, invisibly to the type system |
| Gate the trigger behind a runtime toggle for I2 | Unnecessary: firing only on a status *change* grandfathers legacy data |
| Validate existing rows (`NOT VALID` then `VALIDATE`) | Would block deployments holding legacy rows — the I2 hazard |
| A duplicate reconcile implementation in the worker | Drift between what a caller sees and what runs unattended |
| `problems.reconciled_at` for rotation | A migration and an environment divergence for what a cursor does |
| Let the worker enforce regardless of the flag | Makes the operator switch a fiction |

## 5. Consequences

**Additive.** One migration (a function and a deferred constraint trigger), three
new environment variables, all off or defaulted. No route changes. Existing
deployments keep their legacy rows and can still correct them.

**A behavioural change worth calling out:** a raw `INSERT` of an unsupported
`VRF`/`DRV`/`RFT` claim now **fails** where it previously succeeded. That is the
point, but any out-of-band tooling that seeds such rows — fixtures, imports,
ad-hoc scripts — must now insert the evidence in the same transaction.

**What the plan does NOT claim, now that it is complete.** Eleven of fifteen laws
still have no detector, and are reported as unchecked rather than clean. Four
have a partial database backstop and **none is fully held** — `fullBackstops`
remains `0`. Enforcement and the worker are both off by default. The system can
now *find* and *prevent* considerably more than it could, and it says precisely
where it still cannot.

## 6. Verification

| Suite | Asserts |
|---|---|
| `test/integration/database-backstops.postgres.test.ts` (17) | **real Postgres**: raw unsupported `VRF`/`DRV`/`RFT` refused; voided-only and contrary-only refused; **accepted when evidence arrives later in the same transaction** (the cloner's order) and via the API's assert-then-promote order; a promotion with nothing behind it refused; unproved statuses untouched; the backstop admits what only the gate can catch (weak grade, missing verification); **I2** — a legacy row stays writable and correctable |
| `test/routes/reconcile-worker.test.ts` (17) | off by default; a tick finds a divergence with no caller; report-only unless enforcement is enabled, and audited as `reconcile` when it is; quiet on a clean ledger; budget respected and `skipped` reported; rotation reaches every problem and wraps; runs/duration/structured-record telemetry; a failed tick is counted and never thrown |
| `test/integration/adversarial-bypass.postgres.test.ts` (23) | restructured: three bypasses now assert **prevention**, the rest still assert detection |
