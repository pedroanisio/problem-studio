---
title: "ADR-0028: The Three-Way Parity Guard and the Adversarial Bypass Suite (v9.5.0)"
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

# ADR-0028: The Three-Way Parity Guard and the Adversarial Bypass Suite (v9.5.0)

| | |
|---|---|
| **Status** | Accepted — additive |
| **Date** | 2026-08-15 |
| **Scope** | `src/domain/law-parity.ts`; quarantine axis on `claim_audit_log`; three unaudited mutation paths closed; the raw-SQL bypass suite |
| **Plan** | [ledger-integrity-plan.md](../history/ledger-integrity-plan.md) steps A7–A8 |
| **Builds on** | [ADR-0024](./0024-law-registry-and-enforcement-telemetry.md), [ADR-0026](./0026-audit-completeness-and-conformance-derivation.md), [ADR-0027](./0027-reconciliation-and-system-state.md) |

## 1. Two gaps

**A7 — nothing stopped a law from being half-wired.** A1 made the laws data; A2
gave them counters, A4 detectors, A3 an audit path. Nothing checked that a law
had all four. A gate added tomorrow with no detector is invisible to
reconciliation, one with no metric is invisible to `/metrics`, and one that
mutates state outside A3's helper is invisible to the audit log.

**A8 — every conformance test so far cheated.** They all built their divergence
*through the API*, by finding a legal sequence of writes that leaves an illegal
state behind. That proves the detector notices what this system does to itself.
It proves nothing about the case the detector exists for: **a writer with a
database connection, against which the HTTP gates are not a control at all.**

## 2. Decision — A7

### 2.1 The rules are a pure function, so the guard can be proved to fail

`lawParityViolations(registry, exclusions)` and `auditParityViolations(files)`
([src/domain/law-parity.ts](../../src/domain/law-parity.ts)) take their input as
arguments rather than reading the real registry.

That is the whole design. **A static check that cannot fail is the characteristic
failure mode of static checks**: it passes forever, including through the
regression it was written to catch. Because the rules are functions, the suite
runs them against ten deliberately broken registries — no gate, no metric, an
unsafe label, a duplicate label, no detector and no exclusion, a token
rationale, a stale exclusion, no rules — and proves each one bites *before*
trusting the assertion that the real registry is sound. A negative control
proves a sound registry reports nothing.

### 2.2 The exclusion lists are the deliverable

Nine laws have no detector and that is fine. What is not fine is silence. Each is
declared in `UNDETECTED_LAWS` with the reason it is **not decidable from the
stored record**, and the rationale must exceed a length floor so "not yet" cannot
pass as a decision. The reasons are substantive, not filler:

| Kind | Laws | Why no detector is possible |
|---|---|---|
| Governs an **event**, not a state | `VISION:merge`, `FRAME:session-boundary` | Nothing distinguishes a legal merge from an illegal one after the fact |
| Governs a **transition** | `ADR-0003:claim-transition-matrix`, `ADR-0003:transition-provenance` | Legality depends on how the claim got here; the audit log only records that from ADR-0026 onward |
| Already held by the **database** | `ADR-0003:claim-state-legality`, `reference-policy:STRICT` | A detector would report zero over a state that cannot be stored |
| **Derived on read** | `FRAME:problem-verdict` | The read *is* the derivation; stored state cannot disagree with it |
| **Undecidable** in general | `ADR-0011:falsifier-admission` | The ADR says so; the syntactic half already ran at admission |
| Honestly **not done** | `ADR-0008:grounded-obstruction-triage` | Decidable, but from rows the derivation does not load. Declared not-done rather than half-done |

Both lists are checked in **both directions**. A stale exclusion — for a law that
has since gained a detector, or a file that no longer mutates state — is a claim
about the system that stopped being true, and it would mask the next real gap.
That reverse check earned its keep immediately: it caught an exemption this ADR's
own author had written for `reasoning/routes.ts`, which turned out to mutate
canonical-triple fields and nothing epistemic.

### 2.3 The guard found three unaudited mutations, including one from this plan

ADR-0014 makes a quarantined claim **unusable as a premise** — a fact about its
epistemic standing, not a flag. Three paths were setting or clearing it with no
audit row at all:

| Path | What it did |
|---|---|
| `raiseConflict` (crud/factory.ts) | Imposed quarantine on both parties, silently |
| `resolveConflict` (frame/conflicts.ts) | Lifted it, silently |
| **reconciliation's quarantine action (A5)** | Imposed it, silently — three steps after ADR-0026 closed the identical hole for the sweep |

The third is the one worth dwelling on. **This plan reopened the hole it exists
to close, in the step immediately after closing it**, and no human review caught
it. A build-time guard did.

Quarantine gets its own audit axis (`previousQuarantined` / `newQuarantined`)
rather than being squeezed onto the lifecycle or quality columns, for exactly the
reason ADR-0026 refused to map `VRF→OPN` onto a lifecycle status: recording it on
an axis it did not move is a lie about what changed, and would put quarantines in
the results of anyone filtering for demotions. `SystemClaimMutation` is now a
discriminated union on `axis`, so a caller must **say** which axis moved.

### 2.4 A limitation, stated

`auditParityViolations` is **file-level**: a file that mutates epistemic state
somewhere and calls the helper somewhere passes, even if the two are not the same
code path. That is exactly how the reconciliation hole slipped past it — the
demotion branch calls the helper, so the file was clean.

The scan is kept crude on purpose (it must catch a mutation written in a way
nobody anticipated, and a false positive costs one line in the exemption map)
but it is not sufficient alone. The split is deliberate: **the static guard
catches "this file never audits at all"; behavioural tests catch "this particular
mutation does not audit."** Both exist, and neither is presented as the other.

## 3. Decision — A8

Eleven bypasses written with **raw SQL**, one per divergence class, against real
Postgres. Several manufacture states **no request can produce** — the write gate
refuses the second edge of a cycle outright, which is precisely why a detector
for it has to exist and precisely why a route test could never reach it.

Each bypass is asserted **observable in every instrument**: the persisted finding
with its age, the state view's `byLaw` and `oldestObservedAt`, the counter, and —
when enforcement acts — the audit row with `systemActor: "reconcile"`. Detection
nobody can see is detection nobody acts on. The bypassing rows are also stamped
`write_path: 'direct'` by ADR-0026's trigger, so they admit their provenance
before reconciliation says anything.

And the negative, which is half the value: **a legally-built problem reports
zero** — while still reporting the nine laws it cannot check, because the clean
case is exactly where "no findings" is most likely to be misread as "verified".

A coverage test asserts the section exercises every law in `DETECTED_LAWS`, so it
cannot silently cover less than it claims.

### 3.1 A test-infrastructure trap worth recording

The suite was first written as three top-level `describe`s each building its own
database. `src/generated/db.ts` holds a module-level drizzle singleton bound to
the first pool it sees, so the second and third apps kept talking to the first
database and their `beforeAll` hooks errored.

**Vitest reports an errored `beforeAll`'s tests as _skipped_, not failed.** The
summary read `12 passed | 11 skipped` and nothing looked wrong — two thirds of an
adversarial suite quietly doing nothing, in the step whose entire purpose is
proving the detector works. It now uses one database and three **tenants**, which
is the stronger boundary anyway since two of the sections assert tenant-scoped
counts.

## 4. Alternatives rejected

| Alternative | Why not |
|---|---|
| Assert parity inline in a test | Cannot be proved to fail; the rule and its proof would be the same code |
| Omit undetected laws rather than declare them | A silent gap and a declared one are different artifacts |
| Record quarantine on the lifecycle or quality axis | A lie about what changed; pollutes demotion queries |
| A sentinel `system` agent for conflict quarantine | Already rejected in ADR-0026 for the same reason |
| AST-based audit scan | Cannot catch a mutation written in an unanticipated shape; the crude scan plus behavioural tests covers more |
| Build bypass states through the API | Impossible for half of them, and it would test the wrong thing |
| Prove the bypasses on pg-mem | No triggers, no RLS, no constraints — theatre |

## 5. Consequences

**Additive.** One migration (two nullable columns, one widened CHECK), no
behavioural change to any existing route except that three previously silent
mutations now write an audit row. `SystemClaimMutation` gains a required `axis`
discriminator — a compile-time break for out-of-tree callers, which is intended.

**What this does NOT do.** It adds no enforcement. A7 makes half-wiring a build
failure and A8 proves the detector against real bypasses; **the states are still
detected after the fact, not prevented.** A9's database backstops are what make
some of them unstorable. What A8 does establish is that enabling A5's enforcement
is now a defensible operator decision rather than a leap — the detector has been
tested against the adversary it was built for.

## 6. Verification

| Suite | Asserts |
|---|---|
| `test/architecture/law-parity.test.ts` (21) | the real registry passes; every `enforcedBy` names a function that exists; exclusions are declared, justified, and not stale — in both directions; **ten broken registries each trip the rule they violate**, and a sound one trips nothing |
| `test/routes/system-audit.test.ts` (+4) | raising a conflict audits the quarantine it imposes; resolving one audits the quarantine it lifts; the quarantine axis does not claim a status transition |
| `test/integration/adversarial-bypass.postgres.test.ts` (23) | **real Postgres**: eleven raw-SQL bypasses, one per divergence class, each detected; each visible in the finding, the state view, the counter and the audit row; demotion is `OPN` never `RFT`; a second run is idempotent and closes the finding; a lawful problem is silent while still reporting what it cannot check |
