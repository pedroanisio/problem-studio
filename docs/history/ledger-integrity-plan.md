---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code (adv-planning skill)"
  date: "2026-08-15"
---

# Ledger Integrity Plan — enforcement that survives an untrusted writer, and can be seen

> **Status: COMPLETE — A1–A2 (v9.2.0), A3–A4 (v9.3.0), A5–A6 (v9.4.0),
> A7–A8 (v9.5.0), A9–A10 (v9.6.0).** All ten steps have shipped (ADRs 0024 and
> 0026–0029). Opened 2026-08-15 at `7b9751e`, API v9.1.0. Every finding carries a
> `file:line` as of that commit. The **Execution Ledger** at the bottom is the
> source of truth for progress, not this banner. *(Banner corrected 2026-12-09; it
> had read "NOT STARTED" after the plan completed.)*

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

## Problem

**Every epistemic law in this system is enforced exactly once, in the HTTP write
path — and none of it is visible.** Two failures, one root.

**Enforcement has one door.** Tenancy is defended three times: an application
check, one of **50 `*_stamp_tenant_id` triggers**, and `ENABLE`+`FORCE ROW LEVEL
SECURITY` on **53 tables**. Epistemics is defended once, by the **13 `enforce*`
functions** in [factory.ts](../../src/application/crud/factory.ts). Zero of the 50
triggers enforce a FRAME law. So `UPDATE claims SET quality_status='VRF'` on a
claim with no evidence succeeds, persists, and is **indistinguishable from an
earned VRF** — and `planSweepDemotions` will not catch it, because it traverses
justification for refuted/superseded nodes and a hand-set status with no
dependencies is unreachable by that traversal.

**And the system cannot show you its own behaviour.** Three gaps, verified:

* **The rules are not enumerable.** Thirteen gates and seven laws exist as
  functions and scattered `law:` string literals. Nothing serves *"here is every
  rule this system enforces."*
* **Refusals are invisible by law.** The metrics registry
  ([observability.ts:151](../../src/generated/middleware/observability.ts#L151))
  counts `http_requests_total` by route and status. A `422` tells you *something*
  was refused, never *which law fired*. "How often does the premise gate stop
  someone, and whom?" is unanswerable today.
* **System-derived mutations are unaudited.** `claimAuditLog` records
  `previousState → newState` with `changedByAgentId` — but only for *authored*
  transitions through the factory's `lifecycleAudit`. The sweep demotes VRF
  claims to OPN with a direct `.set()` and writes **no audit row**
  ([sweep.ts](../../src/application/frame/sweep.ts)). The ledger changes and the
  audit trail is silent precisely where the system acted on its own.

That third one is a hole **today**, not a consequence of this plan.

**Cost of inaction.** The ledger's whole claim is that truth status is derived
from evidence rather than asserted. A stored status no derivation supports is an
assertion wearing the costume of a derivation. Adding detection without
observability would repeat the mistake one level up: machinery whose own
behaviour nobody can see is the thing this project calls theatre.

**Success outcome.** A write that bypasses the gates becomes **visible** —
prevented where a database constraint can honestly express the law, detected
where it cannot, and in both cases **counted, audited, and readable as state**.

---

## The refinement: observability is not a layer on top

The obvious shape — build the detector, then bolt on dashboards — produces a
second set of names for the same laws, maintained by hand, that drifts. This
codebase has been burned by exactly that: three tenant-owned tables sat in the
RLS proof for months **listed but never seeded**, so a green suite proved nothing
for them.

So the spine of this plan is a **single law registry**, and everything else is
that registry seen from a different angle:

```text
                    LAW_REGISTRY  (one source of truth)
                          │
   ┌──────────┬───────────┼───────────┬────────────┬──────────┐
   ▼          ▼           ▼           ▼            ▼          ▼
enforcement  detection  telemetry   audit      documentation  parity
(the gate)   (conform-  (metric     (reason    (GET /frame/   guard
             ance)      label)      code)       laws)         (3-way)
```

This is the codebase's own idiom, not an invention. `TOOL_REGISTRY` is documented
as *"data, not code. One source drives three consumers."* `ERROR_REGISTRY` drives
the taxonomy, the OpenAPI enum and the factories. A law list maintained
separately from the gates would lie the same way a tool list maintained
separately from the spec would.

**"Embedded in the core" has a testable meaning here.** The telemetry hook lives
where the `DomainError` carrying `law` is *constructed* — not at call sites — so a
new gate cannot be un-instrumented without deliberately avoiding the error
factory. The audit hook lives in one system-mutation helper, so a mutation path
that skips the audit is a build failure. Instrumentation you have to remember is
instrumentation that will be forgotten.

---

## The distinction this plan rests on

| | Holds against | Cost |
|---|---|---|
| **Prevention** (constraint/trigger) | any writer | only expressible for local, cheap rules |
| **Detection** (reconciliation) | any writer, after the fact | needs a run; window of exposure |
| **Derive-on-read** (never store) | any writer, always | prohibitive for graph-reachable state |
| **Observation** (telemetry + audit) | nothing — it prevents nothing | cheap, and the only one that makes the other three legible |

The S6 counters prove the third is strongest: computed on read, stored nowhere,
so a direct SQL writer moves them automatically. **You cannot desync a value that
is never stored.** That does not generalise to `qualityStatus`, which is read
constantly and derived from a graph — hence this plan is mostly the middle rows,
with the fourth wrapped around all of them.

---

## Scope

**In scope:** the epistemic invariants the 13 gates enforce; the machinery to
detect or prevent their violation by a non-application writer; and the
instrumentation that makes the rules, the actions and the resulting state
inspectable.

| Zone | Paths |
|---|---|
| `z-domain` | `src/domain/**` |
| `z-frame` | `src/application/frame/**` |
| `z-schema` | `src/generated/db/**`, `drizzle/**` |
| `z-infra` | `src/generated/middleware/observability.ts`, `src/generated/webhooks/**`, `src/generated/db.ts`, `src/generated/buildApp.ts` |
| `z-tests` | `test/**` |
| `z-docs` | `docs/**`, `FRAME-VISION.md` |

**Not in scope, and why:**

- **Moving the laws into the database wholesale.** Disqualified, not
  deprioritised: ADR-0015/0016 require every refusal to carry `law`,
  `violations[].rule` and an actionable `remediation`. A raw constraint violation
  carries none of that. The refusal quality *is* the product.
- **A new metrics stack.** `observability.ts` already implements Prometheus
  counters, histograms and a registry, mounted at `/metrics`. This plan *uses*
  it. Introducing OpenTelemetry, a TSDB or a dashboard product is a separate
  decision with separate operational cost.
- **Prevention for graph-reachability rules.** Acyclicity in SQL means recursive
  CTEs in triggers — a second implementation of a grammar the application owns,
  which ADR-0020 established as a defect.
- **Access-layer hardening.** Reduces *who* can bypass rather than making a
  bypass visible. Complementary, different plan.

---

## Work items

Ordered by value per cost. **A1–A3 pay off against the system as it exists
today**, before any detection machinery is built: they make the rules
enumerable, the refusals countable, and the system's own mutations auditable.
The operator can stop after A3 and be strictly better off.

### A1 — The law registry · **S**

`src/domain/laws.ts`: one entry per enforced epistemic law — id, the ADR that
introduced it, the gate that enforces it, the detector that reconciles it, the
metric label, whether a database backstop exists, and severity.

Served at `GET /frame/laws`, alongside the existing `GET /frame/vocabulary` —
read from the same constants the write path uses, so it cannot drift from what
the API actually does.

**Done when.** Every `law` string literal in the gates comes from the registry,
and the served list matches the enforced set.

---

### A2 — Enforcement telemetry, at the error boundary · **M**

Every gate decision becomes a labelled signal: refusals counted by law and rule,
and **allowed gated writes counted too** — a refusal count without a denominator
cannot answer "is this gate load-bearing or vestigial?"

The hook lives where the `DomainError` carrying `law` is constructed
([factories.ts](../../src/application/errors/factories.ts)), not at the thirteen
call sites. That placement is the point: a future gate cannot be
un-instrumented without deliberately bypassing the error factory.

Also: one structured log line per refusal carrying `law`, `rule`, `remediation`,
tenant, and the request id already on the envelope's `instance`, so a refusal in
the logs joins to the request that caused it.

**Done when.** `/metrics` answers "how many times did each law fire, and against
what volume", and a refusal is greppable by law.

---

### A3 — Audit completeness for system-derived mutations · **M**

**Closes a hole that exists today.** `claimAuditLog` records only authored
transitions; the sweep's demotions write nothing. A system that silently changes
epistemic state has an audit trail with a hole exactly where the system acts.

One helper for system-derived mutations, writing `claimAuditLog` with a system
actor, the law that caused it, and the prior value. The sweep's demotions and the
merge's dirty-marking are retrofitted through it.

Same step: **write-path provenance.** `withTenant` already sets `app.tenant_id`
and `app.role` via `set_config` ([db.ts:39](../../src/generated/db.ts#L39)); adding
`app.write_path` and stamping it turns *"this row is wrong"* into *"this row is
wrong and did not come through the API"* — the difference between a mystery and
a diagnosis.

**Done when.** No path mutates a claim's epistemic state without an audit row,
and a row written outside the API is identifiable as such.

---

### A4 — The conformance derivation · **M**

A pure function in `src/domain/conformance.ts`: given a problem's claims,
evidence, verifications, relationships and justification sets, return every place
where **stored state disagrees with what the record supports**. No I/O, shaped
like `planSweepDemotions`, which is already a pure planner the route executes.
Each divergence is keyed by **A1's law id**.

Covers the laws whose violation is decidable from the record: `VRF`/`DRV` with no
qualifying evidence (C2); below declared `minStrength`; `RFT` with no contrary
evidence; a cycle through justification sets or `depends_on` (C5); a
premise-bearing row with no acting session (ADR-0021); a quarantined claim
serving as a premise (ADR-0014); voided evidence still counted as support.

**Done when.** Every divergence class is produced from a hand-built record with
no database, and each is tagged with the law it violates.

**Depends on** A1.

---

### A5 — The reconciliation run · **L**

`POST /problems/{id}/reconcile` executes A4 and records the result.

**Findings get their own table.** `gateRecords` is clause/trial-scoped and
`findings` means *an empirical finding about the problem* — recording *"this
row's stored status is unsupported"* in either is a category error. A
`conformance_findings` row names the claim, the law, the divergence, the prior
status, and when it was observed.

Where the derivation is authoritative the claim is **demoted to `open`** — never
`refuted`, because unsupported is not false. Where ambiguous, **quarantined**.
Both go through A3's audit helper and A2's counters, so a reconciliation action
is as visible as a refusal. Ships **report-only** by default (decision I1).

**Done when.** A hand-written illegal state is reported, acted on per posture,
audited, counted — and a clean problem reports nothing.

**Depends on** A3, A4.

---

### A6 — The system-state read model · **M**

One view that answers *"what is the state of this system, and of its rules?"*:

* the rules — every law, whether it has a gate, a detector, a backstop, and how
  often it fired;
* the ledger — claims by `qualityStatus`, quarantined, dirty, unreviewed per open
  session;
* the divergence — open conformance findings by law, and their age;
* the coverage — **which laws are not checked at all**, stated rather than implied
  clean.

That last bullet is the one that keeps this honest. A report that says "no
divergence found" while silently omitting three unchecked laws is the same lie in
a nicer format.

**Done when.** A single call distinguishes *"no divergence"* from *"not checked"*,
and the rule list is derived from A1 rather than restated.

**Depends on** A1, A5.

---

### A7 — The three-way parity guard · **S**

An architecture test asserting that **every law in the registry has a gate, a
detector-or-declared-exclusion, and a metric** — so adding a law, or a gate,
without detection or without instrumentation fails the build.

Extends to audit: every code path that mutates epistemic state must route through
A3's helper.

Deliberate exclusions (tenancy — already defended three ways; idempotency — not
an epistemic law) live in an explicit map with rationales, exactly as
`EXCLUDED_OPERATIONS` does on the MCP surface. **The exclusion list is as much
the deliverable as the check**: a silent gap and a declared one are different
artifacts.

The guard must itself be proven able to fail, against a simulated unregistered
law — a static check that cannot fail is the failure mode of static checks.

**Done when.** A new gate with no detector, no metric, or no audit path turns the
build red.

**Depends on** A2, A3, A4.

---

### A8 — The adversarial bypass suite · **L**

**The only honest test of a bypass detector is a bypass.** These tests write
illegal states with **raw SQL** — around every gate — and assert reconciliation
catches each one. Real Postgres, not pg-mem, which models no triggers, no RLS and
no constraint behaviour; a pg-mem proof here would be theatre of the kind this
plan exists to remove. Pattern established by
[tenant-rls.postgres.test.ts](../../test/integration/tenant-rls.postgres.test.ts).

Extended by this refinement: a bypass must also be **observable**. Each case
asserts the finding *and* that the state view (A6) reports it, the counter (A2)
moved, and the audit row (A3) exists. Detection that nobody can see is detection
nobody acts on.

Plus the negative: a legally-built problem produces zero findings, so the
detector is not simply alarming on everything.

**Done when.** Every class A4 models is manufactured out-of-band, detected, and
visible in all three instruments — and the clean case is silent in all three.

**Depends on** A5, A6.

---

### A9 — Database backstops where a law is locally expressible · **M**

Constraint triggers for the rules a database can hold **without duplicating a
grammar the application owns**: `VRF`/`DRV` requires at least one non-voided
supporting evidence row; `RFT` requires a contrary one.

**Strictly weaker than the application gate** — existence, not type, strength or
verification record — and documented as backstops, never as the enforcement.
Precedent: `claims_problem_canonical_hash_uniq` is a partial unique index the
factory calls *"the backstop in real Postgres"* while the application does the
richer check.

**Done when.** A raw-SQL insert of an unsupported VRF is refused by Postgres
itself, and every legitimate write path — migrations, RLS seeds, the demo cloner
— still runs.

**Depends on** A1.

---

### A10 — Make "periodically" true · **M**

`FRAME-VISION.md` says the system *"periodically revalidates broadly."* Today both
the sweep and reconciliation are endpoints: nobody runs unless a caller asks.
That gap is why detection alone would still leave an unbounded window.

A scheduled worker runs reconciliation per problem under the sweep's existing
budget-and-frontier discipline, emitting its own telemetry (runs, duration,
findings) so an unattended process is not an unobservable one. Precedent:
[worker.ts:129](../../src/generated/webhooks/worker.ts#L129). **Off by default**;
interval, budget and enable flag are configuration.

**Done when.** With the worker enabled, an illegal state is found with no caller,
and the run is visible in `/metrics` and the state view.

**Depends on** A5.

---

## Acceptance criteria

1. Every enforced law is served by `GET /frame/laws`, derived from the same constants the gates use.
2. `/metrics` answers how often each law fired, against a denominator of allowed gated writes.
3. No path mutates a claim's epistemic state without an audit row — including the sweep.
4. A row written outside the API is identifiable as such.
5. Every divergence class is produced by a pure function with no database, keyed by law id.
6. A hand-written illegal state is detected, classified, audited, counted, and demoted or quarantined per posture.
7. Detection is proved **through a real bypass** — raw SQL, real Postgres — and the bypass is visible in the state view, the counters and the audit log.
8. A legally-built problem produces zero findings in all three instruments.
9. The state view distinguishes *"no divergence found"* from *"this law is not checked."*
10. Adding a law or gate without a detector, a metric, or an audit path fails the build.
11. An unsupported `VRF` is refused by the database itself, independent of the application.
12. With the worker enabled, detection happens with no caller and the run is observable.
13. `npm run lint`, `npm test`, `npm run check:docs`, `npm run check:db-generate` pass; coverage holds the 90 % floor.

---

## Risks

| # | Risk | Sev | Likelihood | Mitigation |
|---|---|---|---|---|
| R-1 | Backstop triggers reject legitimate writes — migrations, backfills, the demo cloner — and break deploys | high | likely | Scope triggers to the epistemic columns; test every legitimate path before shipping. A trigger that blocks a migration is worse than the hole it closes. |
| R-2 | The detector disagrees with the gate: legal on write, illegal on read | high | possible | A7's parity guard names the pairing through A1's registry; detector tests assert against the SAME fixtures as gate tests. Disagreement is a build failure, not a runtime surprise. |
| R-3 | Reconciliation demotes a legitimately-earned claim | critical | unlikely | Demote only where authoritative; quarantine elsewhere; write the finding with the prior status BEFORE mutating; ship report-only (I1). |
| R-4 | Reconciliation is too expensive to run often enough to matter | medium | likely | Reuse the sweep's budget-and-frontier discipline; report partial coverage, never truncate silently. |
| R-5 | Provenance stamping interferes with the tenancy triggers or RLS | high | unlikely | Separate column, separate trigger; the real-Postgres RLS proof must pass unchanged. |
| R-6 | The scheduled worker mutates epistemic state unattended and surprises an operator | high | possible | Off by default; report-only when first enabled; every run emits telemetry and an event. |
| R-7 | The bypass suite proves the detector against its own assumptions | high | possible | Operator reviews the raw-SQL writes for realism: states a human or script would plausibly produce, never states constructed to be easy to detect. |
| R-8 | Detection covers only what A4 models, and an unmodelled law reads as "clean" rather than "unchecked" | medium | almost-certain | A6 reports coverage explicitly and A7 makes the uncovered set declared. Silence about an unchecked law is the lie this plan exists to remove. |
| R-9 | **Metric cardinality explodes** — labelling by law is safe, labelling by claim or tenant is not | medium | possible | Labels are bounded to the law registry and outcome. Per-claim detail belongs in findings and the audit log, which are queryable, not in a counter. |
| R-10 | **Telemetry becomes the new ungated layer** — a dashboard nobody validates, drifting from the gates it claims to describe | medium | possible | The registry is the single source and A7 enforces parity. FRAME-VISION's "No Ungated Layers" applies to instrumentation as much as to claims: these views are derived, never authored. |
| R-11 | **Audit rows for system mutations balloon the table** under a scheduled worker | medium | possible | The worker is budgeted; a reconciliation that changes nothing writes nothing. Retention is an operator decision, recorded before A10 ships. |

---

## Open decisions

| # | Decision | Status |
|---|---|---|
| I1 | Does reconciliation **mutate** or only **report**? | **RESOLVED (A5, 2026-08-15)** as recommended: report-only by default; mutation behind the operator's `RECONCILE_ENFORCE_ENABLED`, refused (not downgraded) when unset. Recommendation stands that it stay off until A8 proves the detector on real bypasses. Originally: **OPEN — operator.** Report-only is safe and useless if unread; mutating is powerful and damages the ledger on a false positive. Recommendation: report-only in A5; enable mutation behind a flag once A8 proves the detector on real bypasses. |
| I2 | Do backstop triggers ship to existing deployments? | **RESOLVED (A9, 2026-08-15):** yes, safely, with no toggle. The check fires only when `quality_status` is BECOMING gated, so legacy violating rows stay writable and a correction (`→ OPN`) is never blocked; nothing can NEWLY become unsupported. Reconcile-then-enable remains good advice, not a precondition. Originally: **OPEN — operator.** Existing data may already violate them, in which case the trigger blocks the very corrections needed. Recommendation: reconcile, clear findings, then enable. |
| I3 | Should `qualityStatus` eventually be derive-on-read like the S6 counters? | **OPEN.** Strongest possible answer to this whole plan; likely prohibitive for graph state. Worth a spike, not a commitment. |
| I4 | **Does the analytical layer stay in-process, or export?** | **PARTIALLY RESOLVED (A6, 2026-08-15):** A6 ships in-process (`/system/state` + `/metrics`), no new dependency. Whether to ALSO export to a TSDB/OTel collector for history and alerting stays **OPEN — operator**; nothing built so far forecloses it. Originally: **OPEN — operator.** In-process (`/metrics` + a read model) has no new dependency and no new failure mode. Exporting to a TSDB or OTel collector buys history and alerting at the cost of an operational surface. A1–A3 are useful either way; this decides A6's ambition. |
| I5 | **Audit and finding retention.** | **PARTLY ANSWERED (A10, 2026-08-15):** the growth worry is smaller than feared — the partial unique index admits one OPEN finding per subject, so a report-only tick over an unchanged ledger writes nothing, and audit rows appear only when state actually changes. Retention of RESOLVED findings and of the audit log over years stays **OPEN — operator**. Originally: **OPEN — operator.** A scheduled worker writing audit rows indefinitely needs a policy. Must be decided before A10, not after. |

---

## Execution ledger

**Update this table every session.** One row per session, appended. Do not
rewrite history — a step that regressed gets a new row, not an edited one.

| Date | Session | Step(s) | Status | Commit | Notes |
|---|---|---|---|---|---|
| 2026-08-15 | plan-open | — | Plan authored at `7b9751e` (API v9.1.0). No code changed. | — | Gap found by reading the enforcement surface: 50/50 triggers are tenancy, 0 enforce a FRAME law. |
| 2026-08-15 | plan-refine | — | Refined: observability made structural. No code changed. | — | Operator direction: the machinery needs an analytical/log layer embedded in the core, not bolted on. Restructured around a single LAW_REGISTRY driving enforcement, detection, telemetry, audit, docs and the parity guard — the `TOOL_REGISTRY` idiom ("one source drives three consumers"). Two verified findings drove it: refusals are invisible by law (`http_requests_total` knows routes and statuses, not laws), and **system-derived mutations bypass `claimAuditLog` entirely** — the sweep demotes with no audit row, a hole that exists today. Steps reordered so A1–A3 pay off against the current system before any detector exists. |
| 2026-08-15 | A1-A2 | A1, A2 | `done` — 33 new tests, API v9.2.0 | (this commit) | LAW_REGISTRY landed with all 15 laws and a BIDIRECTIONAL drift scan: a law emitted-but-unregistered fails, and so does one registered-but-emitted-nowhere (the second direction is the one that catches advertised surface that does not exist). `ErrorExtra.law` narrowed to `LawId`, so an unregistered law is now a build error. **Design change against the plan:** the telemetry hook went to `handleError`, NOT to each DomainError construction site as written in A2 — the boundary counts what actually reached the client, has law/rule/remediation/status/requestId in scope together, and cannot be skipped by a future gate that forgets to opt in. **Denominator is per-ENTITY, not per-law:** a write passing five gates cannot say which one would have fired, so a per-law denominator would be invented rather than measured; an OCC refusal never reaches a gate and so does not move it (still counted under `law="none"`). Coverage published honestly: 15 laws, 0 detectors, 0 backstops. |
| 2026-08-15 | A3-A4 | A3, A4 | `done` — 53 new tests, API v9.3.0 | (this commit) | THE HOLE closed: the sweep demoted claims VRF->OPN and wrote NOTHING to `claimAuditLog`. Partly structural — the table was born on the LIFECYCLE axis and the sweep moves QUALITY, so VRF->OPN was inexpressible. A sentinel `system` agent was REJECTED: a derived change indistinguishable from an authored one is an audit trail that is confidently wrong. `claims.write_path` is a TRIGGER, not a default — an app-level stamp is advisory because a writer that sets its own provenance provides none; proved on real Postgres that a direct INSERT reads 'direct' and cannot launder 'api', and that an outside UPDATE re-stamps a legitimate row. A4's `deriveConformance` CALLS THE GATES' OWN PREDICATES (three extracted from crud/factory.ts) rather than restating them — mitigating R-2 by construction rather than only detecting it at A7. **A1 CORRECTED:** ADR-0024 published `backstop: false` for all 15 laws; writing the migration surfaced 42 CHECK constraints in drizzle/, three of which hold FRAME laws. Claiming a gap that is partly closed is the same defect as claiming coverage that does not exist. `backstop` is now `{constraint, scope, note}` and coverage publishes `fullBackstops` (0) beside `withBackstop` (3), with a test that fails the build if a named constraint is absent from drizzle/. |
| 2026-08-15 | A5-A6 | A5, A6 | `done` — 60 new tests, API v9.4.0 | (this commit) | The detector can finally RUN: 9.3.0 shipped `deriveConformance` with nothing calling it. `conformance_findings` is deliberately NOT a CRUD entity — the generic factory would give it DELETE, and a client able to delete a finding could erase the evidence of its own divergence; the reconciliation run is the only writer. **I1 resolved as recommended:** report-only by default, enforcement gated on BOTH a request parameter and the operator's RECONCILE_ENFORCE_ENABLED, and an unauthorised `enforce` is REFUSED rather than downgraded — a 200 reading `acted: 0` would look exactly like a clean ledger. Policy extracted as a pure planner because some states it decides cannot be BUILT through the API (the gate refuses a cycle, which is why a detector exists). Findings are closed never deleted, `observedAt` never bumped, partial unique index on the OPEN row so a recurrence is a new event with its own age. **Found by a test:** the A6 read model relied on RLS alone for tenant scoping and leaked under pg-mem — a tenant-wide aggregate has no problem row to `enforceTenant` against, so it now carries an explicit predicate too; same posture ADR-0023 found the RLS proof in. `conformance_findings` SEEDED in the RLS proof, not merely listed. **I4 answered for A6's scope only:** in-process read model, no new dependency; export remains open. |
| 2026-08-15 | A7-A8 | A7, A8 | `done` — 48 new tests, API v9.5.0 | (this commit) | The parity rules are PURE FUNCTIONS over a registry, run against TEN deliberately broken registries to prove each bites — a static check that cannot fail is the characteristic failure mode of static checks. Nine undetected laws declared with substantive reasons, checked in BOTH directions; the reverse check immediately caught an over-broad exemption written during this step (`reasoning/routes.ts` mutates canonical-triple fields, nothing epistemic). **THE GUARD FOUND THREE UNAUDITED EPISTEMIC MUTATIONS, ONE OF THEM OURS:** raiseConflict imposing quarantine, resolveConflict lifting it, and A5's own reconciliation quarantine action — added three steps after ADR-0026 closed the identical hole for the sweep, and missed by review. Quarantine gets its own audit axis; recording it on lifecycle or quality would be a lie about what changed. **Known limitation stated, not glossed:** the audit scan is FILE-level, which is exactly how the reconciliation hole passed it (the demotion branch calls the helper, so the file was clean) — the static guard catches 'this file never audits', behavioural tests catch 'this mutation does not audit'. A8: eleven raw-SQL bypasses on real Postgres, several producing states NO REQUEST CAN (the gate refuses a cycle outright), each visible in finding + state view + counter + audit row, plus the negative. **Vitest trap recorded:** an errored `beforeAll` reports its tests as SKIPPED, so the suite first read `12 passed / 11 skipped` with two thirds silently doing nothing. |
| 2026-08-15 | A9-A10 | A9, A10 | `done` — 34 new tests, API v9.6.0. **PLAN COMPLETE (A1-A10).** | (this commit) | A9 is a DEFERRED constraint trigger, not an immediate one: every legitimate writer creates the claim before its evidence (the demo cloner by FK order, the API across requests), so a per-statement trigger would refuse the honest path and admit nothing. Strictly weaker than the gate — existence only, never grade/strength/verification, because a second authority on evidence in PL/pgSQL would drift invisibly to TypeScript. **I2 RESOLVED without an operator toggle:** the check fires only when quality_status is BECOMING gated, so legacy rows stay writable and a correction is never blocked. Three of A8's eleven bypasses stopped being writable and were INVERTED rather than deleted. A10's worker is off by default, bounded with `skipped` reported, observable, never throws, and reads the same enforcement switch the route does — a timer cannot act where a request could not; `runReconciliation` was extracted so it runs EXACTLY what a caller does. **A `problems.reconciled_at` column was built and REMOVED** in favour of an in-memory cursor: it bought a migration, a public server-set field and a pg-mem/Postgres divergence for one ordering concern, and the cost (a restart resumes from the start of the cycle) is stated rather than hidden. **I5 partly answered by design:** the partial unique index means a report-only tick over an unchanged ledger writes NOTHING, so growth is bounded by divergence count not run count; retention of resolved findings stays open. |

**Status vocabulary:** `not-started` · `in-progress` · `blocked` · `done` · `regressed`

### Step status board

| Step | Size | Depends on | Status |
|---|---|---|---|
| A1 Law registry | S | — | `done` |
| A2 Enforcement telemetry | M | A1 | `done` |
| A3 Audit completeness + provenance | M | A1 | `done` |
| A4 Conformance derivation | M | A1 | `done` |
| A5 Reconciliation run | L | A3, A4 | `done` |
| A6 System-state read model | M | A1, A5 | `done` |
| A7 Three-way parity guard | S | A2, A3, A4 | `done` |
| A8 Adversarial bypass suite | L | A5, A6 | `done` |
| A9 Database backstops | M | A1 | `done` |
| A10 Autonomous scheduling | M | A5 | `done` |

A2, A3 and A4 are independent of one another once A1 lands. A9 is independent of
everything after A1.

---

## Session start checklist

1. Read the **Execution ledger** — the banner may be stale; the table is not.
2. `git log --oneline -5`; compare with the last ledger row.
3. Re-verify the finding for the step you are taking. If a `file:line` no longer
   matches, **the plan is wrong and the code is right** — fix the plan first, in
   its own commit.
4. Take one step. Append a ledger row before you finish, whatever the outcome.

---

## Related

- Machine-readable plan: `.repo/storage/01KM18ZD23GC3TDVN7W0GX2000/ledger-integrity-plan.json`
- [`FRAME-VISION.md`](../../FRAME-VISION.md) — "No Ungated Layers", which this applies to instrumentation as well as to claims
- [multi-agent-readiness-plan.md](./multi-agent-readiness-plan.md) — S1–S8, complete; same threat model, other half
- [ADR-0015](../adr/0015-agent-navigable-error-envelope.md) / [ADR-0016](../adr/0016-epistemic-remediation-vocabulary.md) — why the laws cannot simply move into the database
- [ADR-0020](../adr/0020-optimistic-concurrency-contract.md) — one implementation of a grammar
- [README.md](../../README.md) — repository overview
