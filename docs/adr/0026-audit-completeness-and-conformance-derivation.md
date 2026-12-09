---
title: "ADR-0026: Audit Completeness, Write-Path Provenance, and the Conformance Derivation (v9.3.0)"
status: accepted
date: "2026-08-15"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
amends: ["ADR-0024"]
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-15"
---

# ADR-0026: Audit Completeness, Write-Path Provenance, and the Conformance Derivation (v9.3.0)

| | |
|---|---|
| **Status** | Accepted — additive |
| **Date** | 2026-08-15 |
| **Scope** | `claim_audit_log` widened; `claims.write_path` + trigger; `src/domain/conformance.ts`; two CHECK constraints; **corrects ADR-0024's `backstop` field** |
| **Plan** | [ledger-integrity-plan.md](../history/ledger-integrity-plan.md) steps A3–A4 |
| **Builds on** | [ADR-0024](./0024-law-registry-and-enforcement-telemetry.md) (the law registry these findings are keyed by), [ADR-0021](./0021-gate-serialization-and-mandatory-session.md), [ADR-0003](./0003-claim-transition-matrix.md) (provenance is declared, never inferred) |

## 1. Three gaps

**A3a — the audit trail had a hole exactly where the system acts.** `claim_audit_log`
recorded only *authored* transitions: `applyUpdate` writes a row when an agent
moves a claim's lifecycle status, and dedup supersession and the reasoning
routes each write their own. **The sweep did not.** It demotes a claim's
`quality_status` from `VRF` to `OPN` — trusted knowledge losing its standing,
the most consequential mutation this system performs — and wrote a `gateRecords`
row and an event and nothing else.

So *"who changed this claim?"* was answerable for every change an agent made
through the API and unanswerable for every change the system made to itself.
That is exactly backwards: an authored change has an author to ask; a derived
one has only its trail.

Part of the reason was structural, and worth recording because it explains why
this was never a simple missing `INSERT`. The table was born on the **lifecycle**
axis (`asserted`/`assumed`/`proven`/`refuted`/`superseded`) and the sweep moves
the **quality** axis. `VRF→OPN` was *literally inexpressible* in the schema.

**A3b — nothing distinguished an API write from any other write.** The HTTP gates
are not a control against a writer with a database connection. Until now such a
row was indistinguishable from a legitimate one.

**A4 — nothing read the ledger back.** Every law was enforced on the way *in*.
Nothing ever asked the opposite question: *given what is stored right now, does
the record still support what the rows claim?*

## 2. Decision

### 2.1 One door for system-derived mutations

`recordSystemClaimMutation` ([src/application/audit/system-audit.ts](../../src/application/audit/system-audit.ts))
is the single door. It exists as a function rather than three inline `INSERT`s
specifically so A7's parity guard has one call site to assert against: *every
code path that mutates epistemic state routes through here.* An inline insert
would satisfy the letter of the audit and silently drift from its shape.

`claim_audit_log` gains `previous_quality_status`, `new_quality_status`,
`system_actor` and `law`; `new_state` and `changed_by_agent_id` become nullable.

**A system actor is not an agent.** Minting a sentinel `system` agent row was the
easy option and the wrong one: a derived demotion would become indistinguishable
from one that agent authored, and the audit trail would be **worse than empty —
confidently wrong**. So `changed_by_agent_id` is nullable, `system_actor` names
what acted, and a database CHECK holds that exactly one is set.

The sweep's two demotion causes carry **different laws**, because they are
different rules: a collapsed justification is `C2` recomputed, a fully-voided
support is `ADR-0011:evidence-lifecycle`. One label for both would make the
audit trail unqueryable by cause, which is the only question worth asking of it.

### 2.2 Write-path provenance is a TRIGGER, not a column default

```sql
NEW."write_path" := COALESCE(NULLIF(current_setting('app.write_path', true), ''), 'direct');
```

`withTenant` sets `app.write_path = 'api'` alongside the tenant and role it
already sets. A `BEFORE INSERT OR UPDATE` trigger overwrites whatever the row
carried with what the *session* can prove.

This shape is deliberate: **an application-level stamp is advisory, because a
writer that can set its own provenance provides none.** A direct writer supplying
`write_path = 'api'` is overwritten to `'direct'`, and a row that arrived
legitimately and was tampered with afterwards is re-stamped on the UPDATE. Both
are proved against real Postgres.

**This is diagnosis, not prevention.** It does not stop a direct write; it turns
*"this row is wrong"* into *"this row is wrong AND did not come through the
API"*. Prevention is A9's problem.

`crud/factory.ts` also stamps `'api'` in the application layer — not as a second
line of defence but because pg-mem, which the unit suite runs on, supports
neither triggers nor `current_setting`. Without it the column's contract would
be exercised only by the Postgres suite. The two agree by construction, and in
real Postgres the trigger wins on every row.

### 2.3 The conformance derivation shares its predicates with the gates

`deriveConformance` ([src/domain/conformance.ts](../../src/domain/conformance.ts))
is pure: record in, findings out, no I/O. It is shaped like `planSweepDemotions`,
already a pure planner a route executes.

The load-bearing decision is that it **calls the gates' own predicates** —
`assertClaimEvidenceConsistency`, `assertClaimVerificationConsistency`,
`assertClaimDagAcyclic`, and the newly extracted `meetsMinStrength`,
`quarantinedMembers`, `undisposedMembers`. A detector that restated its gate's
logic would drift from it, and **a detector that disagrees with its gate is worse
than no detector**: it either cries wolf on legal rows or blesses illegal ones
(plan risk R-2). Extracting three predicates out of `crud/factory.ts` so both
sides call one copy is how that is prevented in the first place, rather than
merely detected later by A7.

Six laws are decided, covering seven divergence classes:

| Law | Rule | Divergence |
|---|---|---|
| `C2` | `claim-evidence-law` | `VRF`/`DRV`/`RFT` whose evidence does not qualify |
| `C2` | `claim-verification-record` | `VRF` with no passing verification |
| `C5` | `claim-dag-acyclic` | a cycle through `depends_on`/`implies` rows |
| `C5` | `justification-acyclic` | a cycle that exists **only** through justification sets |
| `VISION:methodic-doubt` | `session-required` / `use-forces-disposition` | a premise nobody disposed |
| `VISION:contradiction` | `conflict-quarantine` | a quarantined claim still holding something up |
| `ADR-0011:evidence-lifecycle` | `evidence-void-terminal` | a proved claim whose only support was voided |
| `ADR-0011:evidence-strength` | `min-strength-not-met` | support below the claim's declared floor |

`DETECTED_LAWS` is exported so the complement — the nine laws this does **not**
decide — is enumerable rather than implied. Those nine are not decidable from the
record alone: they govern the legality of a *transition* (ADR-0003), the shape of
a single write (falsifier admission, void notes), or values derived from rows
this derivation does not load.

## 3. Correction to ADR-0024

**ADR-0024 published `backstop: false` for all fifteen laws and `withBackstop: 0`.
That was false.** Writing A3's migration surfaced 42 named CHECK constraints
already in `drizzle/`, three of which hold FRAME laws:

| Law | Constraint | Holds | Does **not** hold |
|---|---|---|---|
| `ADR-0003:claim-state-legality` | `claims_legal_frame_state` | a logically exact translation of `isLegalClaimState` — the `claim-state-legality` rule is **fully** held | `confidence-level-derived`, `lifecycle-status-derived` |
| `C5` | `claim_relationships_no_self_ref` | the length-1 cycle | every longer cycle; every cycle through justification sets |
| `FRAME:problem-verdict` | `problems_solved_requires_full_confidence` | `V:SOL` requires `verdictConfidence = 1` | V:SOL's GT-3 and clause-violation clauses; all of V:OPN/V:IMP/V:ENC |

Claiming a gap that is partly closed is the same defect as claiming coverage that
does not exist: both make the registry a worse guide than reading the source. It
is the [ADR-0023 §5](./0023-advisory-leases-and-session-feed.md) RLS-proof error
in the opposite direction.

So `backstop` changed from `boolean` to `{ constraint, scope, note } | null`. A
boolean could not carry the fact that matters most: **every one of these
constraints holds some of its law and none holds all of it.** `lawCoverage()`
therefore publishes `fullBackstops` beside `withBackstop` — three laws have a
constraint and **zero** are fully held, and the bare count would read as more
coverage than exists. A test asserts every named constraint actually appears in
`drizzle/`, so an invented reassurance fails the build.

## 4. Alternatives rejected

| Alternative | Why not |
|---|---|
| A sentinel `system` agent row | A derived change becomes indistinguishable from an authored one — an audit trail that is confidently wrong |
| A separate `system_audit` table | "Where did this claim change?" becomes two queries; the trail is split by an implementation detail |
| Map quality→lifecycle to reuse `newState` | `VRF→OPN` has no honest lifecycle equivalent; the mapping would be a lie in the audit log |
| Stamp `write_path` in the application only | Advisory: a writer that sets its own provenance provides none |
| A column `DEFAULT` instead of a trigger | A default is overridden by an explicit value, so a direct writer could launder the row |
| Restate the gates' logic inside the detector | Guarantees eventual drift; risk R-2 is the plan's highest-rated risk |
| Keep `backstop: boolean` and flip three to `true` | Reads as full coverage; not one of the three is fully held |

## 5. Consequences

**Additive.** The migration adds columns and relaxes two `NOT NULL`s — it widens
what is accepted and rejects nothing previously legal. The two CHECKs are `NOT
VALID` so no table scan runs; every historical row satisfies both.

`ClaimAuditLog`'s write surface changes: `newState` and `changedByAgentId` become
optional, and the four new columns are `serverReadFields` — a caller that could
author its own audit row could author a false one.

**What this does NOT do.** It still enforces nothing new on the write path, and
it does not *act* on any divergence — `deriveConformance` is a pure function with
no route in front of it yet. A5 executes it and records findings; A6 reports the
state; A7 makes the gate↔detector pairing a build-time guarantee; A9 adds real
backstops. A3/A4 make divergence **derivable and attributable**; the rest make it
**visible and acted upon**.

## 6. Verification

| Suite | Asserts |
|---|---|
| `test/unit/conformance.test.ts` (33) | every divergence class from a hand-built record; the false-positive guards (a diamond is not a cycle, `contradicts` is not support, a failing verification is not a passing one, zero evidence is C2 not a voiding); determinism; non-mutation; every finding names a registered law **and** a rule that law declares |
| `test/routes/system-audit.test.ts` (12) | the sweep's demotion writes a row on the quality axis, with a system actor, a registry law and a reason; authored transitions unchanged; exactly one row per demotion; a quiet sweep writes none; write-path stamped on create and update and refused from the body |
| `test/integration/write-path-provenance.postgres.test.ts` (8) | **real Postgres**: a raw INSERT is stamped `direct`; a direct writer cannot launder `'api'`; an outside UPDATE re-stamps a legitimate row; both CHECKs reject a row naming neither actor, both actors, or no transition; a legal system row is accepted |
| `test/unit/laws.test.ts` (+2) | a declared backstop names its constraint and states what it does not hold; every named constraint exists in `drizzle/` |
