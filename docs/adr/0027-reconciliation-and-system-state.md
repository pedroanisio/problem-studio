---
title: "ADR-0027: The Reconciliation Run and the System-State Read Model (v9.4.0)"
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

# ADR-0027: The Reconciliation Run and the System-State Read Model (v9.4.0)

| | |
|---|---|
| **Status** | Accepted — additive |
| **Date** | 2026-08-15 |
| **Scope** | `conformance_findings` table + RLS; `POST /problems/{id}/reconcile`; `GET /problems/{id}/conformance-findings`; `GET /system/state`; `src/domain/reconcile.ts` |
| **Plan** | [ledger-integrity-plan.md](../history/ledger-integrity-plan.md) steps A5–A6 |
| **Builds on** | [ADR-0024](./0024-law-registry-and-enforcement-telemetry.md) (law ids, counters), [ADR-0026](./0026-audit-completeness-and-conformance-derivation.md) (the derivation, the audit helper), [ADR-0022](./0022-per-session-revalidation-and-derived-trust.md) (per-session review) |

## 1. Two gaps

**A5 — the derivation had no way to run.** ADR-0026 built `deriveConformance` as
a pure function and left it there. Nothing called it against a live problem,
nothing recorded what it found, nothing acted. **A detector nobody runs is a
detector that does not exist**, and shipping one is worse than shipping none: the
registry would report `withDetector: 6` while nothing had ever been detected.

**A6 — nothing answered "is this deployment healthy?"** Every piece existed and
none were assembled. `GET /frame/laws` listed the rules and knew nothing about
the ledger. `/metrics` counted refusals but is a Prometheus scrape, not an
answer. Findings live one problem at a time. An operator had to visit three
surfaces and do the join by hand, so nobody did.

## 2. Decision — A5

### 2.1 Findings get their own table

`gateRecords` is clause/trial-scoped and records a **verification act**;
`findings` means **an empirical finding about the problem**. Recording *"this
row's stored status is unsupported"* in either is a category error that quietly
corrupts both — a reader counting empirical findings would start counting our
bugs.

`conformance_findings` is **not registered as a CRUD entity**, deliberately. The
generic factory would give it `POST`/`PATCH`/`DELETE`, and **a client able to
delete a conformance finding could erase the evidence of its own divergence**.
The reconciliation run is the only writer; there is no route that creates or
deletes one. That is a stronger guarantee than a read-only flag, because it holds
by construction rather than by configuration.

It carries full RLS (migration 0049) and is **seeded in the RLS proof**, not
merely listed — ADR-0023 found three tables that were listed and never seeded, so
their isolation was *unproven* rather than broken. A finding names which tenant's
ledger diverged and where, which makes it **more** sensitive than ordinary
problem data: a leak tells another tenant exactly where your ledger is weak.

### 2.2 Report-only by default, and enforcement is not a client's decision

Decision I1 resolved as the plan recommended. Two separate gates:

1. `posture` defaults to `"report"`.
2. `posture: "enforce"` **additionally** requires the operator to have set
   `RECONCILE_ENFORCE_ENABLED`.

**A request for enforcement the server has not enabled is REFUSED (422), never
downgraded.** This is the decision most likely to be gotten wrong by being
helpful: a 200 reading `acted: 0` would let a caller conclude the ledger was
clean when nothing had been enforced at all — precisely the lie this plan exists
to remove. The refusal names the environment variable.

### 2.3 The action policy is a pure planner

`planReconciliation` ([src/domain/reconcile.ts](../../src/domain/reconcile.ts))
decides what may be *done*, which is a different and more dangerous question than
what has *diverged*: the derivation reads, this acts on epistemic state, and a
false positive here demotes real knowledge.

Separated from the route for the same reason `planSweepDemotions` is — and for
one more: **some of the states it reasons about cannot be built through the API
at all.** A cycle is refused by the write gate, which is exactly why a detector
for it exists, so a route test could never reach the branch that decides what to
do about one.

| Class | Laws | Action | Why |
|---|---|---|---|
| **Authoritative** | `C2`, `ADR-0011:evidence-lifecycle`, `ADR-0011:evidence-strength` | demote to `OPN` | The claim's own record does not support its status. |
| **Structural** | `VISION:methodic-doubt`, `VISION:contradiction` | quarantine | The *support* is inadmissible; the claim is not disproved. |
| **No target** | any finding with `affectedClaimId: null` (cycles) | report | Every member is equally implicated. |
| **No policy** | anything else | report | A new law arrives with a detector before anyone has decided what to do about it. |

Three rules hold this together:

- **Demote to `OPN`, never `RFT`.** *Unsupported is not false.* A claim whose
  evidence was voided has lost its standing, not acquired a refutation; writing
  `RFT` would assert something the record does not support — the same defect this
  plan removes, in reverse.
- **Quarantine, not demote, for a structural defect.** ADR-0014's quarantine —
  unusable as a premise until resolved — says exactly what is true and no more.
- **No action without a target.** Picking one claim out of a cycle is arbitrary;
  demoting all of them could empty a problem over a single bad edge.

A claim is acted on **once**, however many findings name it, and demotion wins
over quarantine because it subsumes it: a claim that has lost its `VRF` cannot
serve as a premise on the strength of a status it no longer holds.

### 2.4 Findings are closed, never deleted; `observedAt` is never bumped

`observedAt` is *first seen* and is not touched on re-observation, because **"how
long has this been wrong" is the only question that separates a fresh bug from
rot** — and the only reason to persist findings at all. A divergence a later run
no longer derives is **closed** (`resolvedAt`), never deleted: the record that it
happened is the point. Without closing, the open count only ever grows and stops
meaning anything.

A partial unique index enforces one **open** finding per
`(problem, law, rule, subject)`. Resolved rows are excluded, so the same
divergence recurring later is a **new event with its own age**, not a
resurrection of the old one.

Every action routes through ADR-0026's audit helper (`systemActor: "reconcile"`)
and increments `frame_conformance_findings_total{law, rule, action}`, so a
reconciliation action is as visible as a refusal.

## 3. Decision — A6

`GET /system/state` joins four things in one authenticated, tenant-scoped call:
**rules** (every law plus how often it has refused a write in this process),
**ledger** (claims by quality status, quarantined, dirty, unreviewed per open
session), **divergence** (open findings by law, and the age of the oldest), and
**coverage**.

**Coverage is the section that keeps the other three honest.** A clean ledger and
an unchecked law both produce zero findings. A view that could not tell them
apart would report a system as healthy when most of its rules are unenforced
outside the write path — "no divergence found" over a law nothing checks is the
same lie as a green test that asserts nothing. So `coverage.undetected` and
`divergence.uncheckedLaws` are published **beside** the counts. Read a law's
absence from the findings as *unchecked*, never as *clean*.

Two details that would otherwise reintroduce closed bugs:

- **Unreviewed is per session, against that session's own watermark.**
  Aggregating it problem-wide is exactly the bug ADR-0022 fixed — one agent's
  sweep silently emptying another's review queue.
- **"Open" means no verdict and no termination reason**, the same test
  `enforceSessionBoundaryLaw` uses. There is no `endedAt` column, and a second
  definition of *closed* would let the two disagree.

### 3.1 The read model is scoped by an explicit predicate, not by RLS alone

Every other route reaches a problem row and calls `enforceTenant`. This is a
tenant-**wide** aggregate with no such row, so RLS would be the only thing
between one tenant's counts and another's. That is the posture ADR-0023 found the
RLS proof in — isolation *unproven* rather than broken — and a read model is a bad
place to discover it. The predicate and the policy now both have to fail to leak.

This was **found by a test**, not by review: the pg-mem harness has no RLS, so a
route relying on it alone showed another tenant's claims.

Decision I4 is answered only for A6's scope: the state view is **in-process** — a
read model plus the existing `/metrics`, no new dependency and no new failure
mode. Exporting to a TSDB remains open and does not block anything here.

## 4. Alternatives rejected

| Alternative | Why not |
|---|---|
| Record findings in `gateRecords` or `findings` | Category error; corrupts the meaning of both |
| Register `conformance_findings` as a CRUD entity | A client could delete the evidence of its own divergence |
| Enforce by default | A false positive demotes real knowledge before any bypass has been proved (I1) |
| Downgrade an unauthorised `enforce` to `report` | Returns a clean-looking 200 that enforced nothing — the exact lie being removed |
| Demote to `RFT` | Unsupported is not false |
| Demote every member of a cycle | Could empty a problem over one bad edge |
| Bump `observedAt` on re-observation | Destroys the age, which is the only reason to persist |
| Delete a resolved finding | The record that it happened is the point |
| Rely on RLS for the tenant-wide aggregate | One mechanism between tenants; already proven insufficient once |

## 5. Consequences

**Additive.** One new table, three new routes, one new environment variable
(`RECONCILE_ENFORCE_ENABLED`, documented in `.env.example`, off by default). No
existing behaviour changes: with the flag unset, reconciliation reports and
mutates nothing.

**What this does NOT do.** It still enforces nothing on the write path, and it
acts only on the six laws ADR-0026 can decide — the other nine remain unchecked
and say so. A8's adversarial suite is what will prove the detector against real
bypasses; A9 adds the database backstops. Enabling enforcement before A8 is
possible but the plan recommends against it, and the flag exists so that is the
operator's call rather than this ADR's.

## 6. Verification

| Suite | Asserts |
|---|---|
| `test/unit/reconcile-plan.test.ts` (20) | every policy branch: OPN-never-RFT, structural→quarantine, cycle→report, no-target→report, unknown-law→report, one action per claim, demotion beats quarantine, order preserved, purity |
| `test/routes/reconcile.test.ts` (20) | clean problem reports nothing; a real divergence is reported and persisted; report-only mutates nothing; an unauthorised `enforce` is **refused**; no duplicate open findings; a repaired divergence is **closed, not deleted**; `observedAt` survives an action change; counted; tenant-scoped; state filters; strict query |
| `test/routes/system-state.test.ts` (19) | one call, four sections; authenticated; rules derived from the registry with live refusal counts; **"no divergence" distinguishable from "not checked"**; ledger by status/flags; per-session watermarks; closed sessions omitted; tenant isolation; divergence age |
| `test/unit/conformance.test.ts` (+4) | `affectedClaimId` names the claim to act on — the set's holder, the edge's source, `null` for a cycle |
| `test/integration/tenant-rls.postgres.test.ts` | **real Postgres**: `conformance_findings` seeded and isolated |
