---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5.5 via Claude Code — coalesced from reconciliation.md and ledger-provenance.md, written by Claude Opus 5 (1M context) via Claude Code, 2026-08-15"
  date: "2026-12-09"
---

# Ledger integrity: provenance, detection and backstops

This work is subject to the methodological caveats and commitments described in
[@DISCLAIMER.md](../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable
> reference should be taken for granted.

↑ [Documentation index](../README.md) · [Root README](../../README.md) ·
ADRs [0024](../adr/0024-law-registry-and-enforcement-telemetry.md)–[0029](../adr/0029-database-backstops-and-scheduled-reconciliation.md),
[0033](../adr/0033-execution-provenance.md) ·
Plan: [ledger-integrity-plan.md](../history/ledger-integrity-plan.md)

## What this is for

The FRAME laws are enforced **on the way in**, at a gate in the HTTP write path.
This guide covers everything that answers for the ledger *after* a write: who
changed a claim, whether a row came through the API at all, whether what is
stored still satisfies the laws, and what the database refuses on its own.

Four things produce a ledger that no gate would admit today:

- a gate added after a row was written (ADR-0021's mandatory session was
  deliberately not backfilled);
- a bug since fixed, whose rows survived the fix;
- a sweep that demoted a premise while a dependent claim was never re-derived;
- **a writer with a direct database connection**, against which the HTTP gates
  are not a control at all (see [`writePath`](#writepath-did-this-row-come-through-the-api)).

| Question | Instrument | Section |
|---|---|---|
| Who changed this claim, and why? | `claim-audit-log` | [the audit log](#who-changed-a-claim-the-audit-log) |
| Did this row come through the API? | `claims.writePath` | [writePath](#writepath-did-this-row-come-through-the-api) |
| Does the record still support what is stored? | `deriveConformance` → `POST /problems/{id}/reconcile` | [derivation](#the-conformance-derivation), [running it](#running-reconciliation) |
| Is this deployment healthy? Which laws does nothing check? | `GET /system/state`, `GET /frame/laws` | [system state](#the-system-state-view) |
| What can the database itself refuse? | constraint triggers | [backstops](#database-backstops) |
| Is there a record of the work at all? | sweep lints | [provenance lints](#provenance-lints-in-the-sweep) |

---

## Who changed a claim: the audit log

`GET /claim-audit-log?limit=200` and narrow by `claimId` client-side — the list
query schema is `.strict()` and declares no `claimId` filter, so a `?claimId=`
is refused as a parameter the handler cannot honour
([ADR-0026](../adr/0026-audit-completeness-and-conformance-derivation.md)).

A claim's history contains three shapes of row, one per axis that can change.

### An authored transition

An agent moved the claim; the **lifecycle** axis carries the change.

```jsonc
{
  "claimId": "…",
  "previousState": "asserted",
  "newState": "proven",
  "changedByAgentId": "…",     // who did it
  "changedAt": "2026-08-15T…"
}
```

### A system-derived mutation

The system moved the claim; the **quality** axis carries the change.

```jsonc
{
  "claimId": "…",
  "previousQualityStatus": "VRF",
  "newQualityStatus": "OPN",
  "systemActor": "sweep",                     // what acted: sweep | reconcile | conflict
  "law": "ADR-0011:evidence-lifecycle",       // why — resolvable at GET /frame/laws
  "reason": "enumeration sweep: every supporting evidence row is voided {…} — no admissible support remains",
  "metadata": { "causes": ["…"], "problemId": "…", "trigger": "sweep" },
  "changedAt": "2026-08-15T…"
}
```

> **Null fields are omitted from responses throughout this API.** An authored row
> has no `systemActor` key; a derived row has no `changedByAgentId` key. That
> absence is the answer, not a missing field.

### A quarantine change

Quarantine is a third axis ([ADR-0028](../adr/0028-parity-guard-and-adversarial-bypass.md)).
ADR-0014 makes a quarantined claim *unusable as a premise*, which is a fact about
its epistemic standing, so a change to it is recorded on its own columns:

```jsonc
{
  "claimId": "…",
  "previousQuarantined": false,
  "newQuarantined": true,
  "systemActor": "conflict",              // or "reconcile"
  "law": "VISION:contradiction",
  "reason": "contradiction raised (…): both parties are unusable as premises until it is resolved"
}
```

Recording this on the lifecycle or quality axis would be a lie about what
changed, and would put quarantines in the results of anyone filtering for
demotions. Note what is *absent*: no `newQualityStatus`, no `newState`.

### The invariants you can rely on

**Exactly one actor is named.** Never both, never neither — held by the
`claim_audit_log_declares_one_actor` database constraint, not merely by
application code. A system actor is a *separate column* rather than a sentinel
`system` agent, and that choice is load-bearing: a derived demotion that
presented as an authored one would make the audit trail **worse than empty,
because it would be confidently wrong**.

`claim_audit_log_records_a_transition` holds that a row records a change on at
least one axis, so no audit row can say nothing happened.

### Branching on it

```ts
const isDerived = row.systemActor !== undefined;
if (isDerived) {
  // Nobody to ask. Resolve `row.law` at GET /frame/laws to learn which rule
  // forced it, and read `metadata.causes` for the specific rows responsible.
}
```

The two sweep causes carry **different laws**, because they are different rules:

| Cause | `law` |
|---|---|
| Justification reached a refuted/superseded root | `C2` |
| Every supporting evidence row was voided | `ADR-0011:evidence-lifecycle` |

One label for both would make the trail unqueryable by cause, which is the only
question worth asking of it.

---

## `writePath`: did this row come through the API?

Every claim carries `writePath`:

```bash
curl -s $API/claims/$ID -H "authorization: Bearer $JWT" | jq .writePath
# "api"    — written through this service
# "direct" — written by something else
# null     — written before v9.3.0
```

### How it is set

`withTenant` sets `app.write_path = 'api'` per transaction, next to the
`app.tenant_id` and `app.role` it already sets. A `BEFORE INSERT OR UPDATE`
trigger on `claims` stamps the column from that setting:

```sql
NEW."write_path" := COALESCE(NULLIF(current_setting('app.write_path', true), ''), 'direct');
```

A connection that never ran `set_config('app.write_path', …)` — psql, a
migration, an ETL job, a compromised credential — writes rows stamped `'direct'`
**by construction**.

**Why a trigger and not a default:** a writer that can set its own provenance
provides none. A column default is overridden by an explicit value, so a direct
writer could supply `'api'` and launder the row. The `BEFORE` trigger overwrites
whatever the row carried with what the *session* can prove, and an outside
`UPDATE` re-stamps a row that had arrived legitimately.

### What it is not

**Diagnosis, not prevention.** It does not stop a direct write; it turns *"this
row is wrong"* into *"this row is wrong **and** did not come through the API"*.
The [database backstops](#database-backstops) prevent part of what a direct writer
could store; for everything else, an unexpected `'direct'` is a signal to
investigate, not a guarantee that nothing worse happened.

```sql
SELECT write_path, count(*) FROM claims GROUP BY 1;
```

Anything other than `api` (or `null`, for rows predating v9.3.0) on a production
ledger means something wrote around the service.

---

## The conformance derivation

`deriveConformance` ([src/domain/conformance.ts](../../src/domain/conformance.ts))
asks the question the gates never do: *given what is stored right now, does the
record still support what the rows claim?* It is a **pure function** — record in,
findings out, no database. [Reconciliation](#running-reconciliation) is what runs
it against a live problem and persists the results.

```ts
import { deriveConformance, DETECTED_LAWS } from "./src/domain/conformance.js";

const findings = deriveConformance({
  claims, evidence, verifications, relationships, justificationSets, sessionAssessments,
});
// [{ law: "C2", rule: "claim-evidence-law", subjectType: "claim",
//    subjectId: "…", detail: "stored VRF, but …", observed: "VRF" }]
```

### What it decides, and what it does not

Six laws, seven divergence classes:

| Law | Rule | Divergence |
|---|---|---|
| `C2` | `claim-evidence-law` | a proved/refuted status whose evidence does not qualify |
| `C2` | `claim-verification-record` | `VRF` with no passing verification |
| `C5` | `claim-dag-acyclic` | a cycle through `depends_on`/`implies` |
| `C5` | `justification-acyclic` | a cycle existing **only** through justification sets |
| `VISION:methodic-doubt` | `session-required`, `use-forces-disposition` | a premise nobody disposed |
| `VISION:contradiction` | `conflict-quarantine` | a quarantined claim still holding something up |
| `ADR-0011:evidence-lifecycle` | `evidence-void-terminal` | a proved claim whose only support was voided |
| `ADR-0011:evidence-strength` | `min-strength-not-met` | support below the declared floor |

`DETECTED_LAWS` exports exactly that list, so the **nine laws it does not decide
are enumerable** rather than left to be inferred from silence. They are not
decidable from the record alone: they govern the legality of a *transition*
(ADR-0003), the shape of a single write (falsifier admission, void notes), or
values derived from rows this derivation does not load.

### Why it shares the gates' predicates

The derivation calls `assertClaimEvidenceConsistency`,
`assertClaimVerificationConsistency`, `assertClaimDagAcyclic`,
`meetsMinStrength`, `quarantinedMembers` and `undisposedMembers` — the same
functions `crud/factory.ts` calls on the write path. A detector that restated its
gate's logic would drift from it, and **a detector that disagrees with its gate
is worse than no detector**: it either cries wolf on legal rows or blesses
illegal ones. The parity guard ([ADR-0028](../adr/0028-parity-guard-and-adversarial-bypass.md))
keeps every law wired to a gate, a detector or a declared exclusion.

---

## Running reconciliation

```bash
curl -sX POST "$API/problems/$PROBLEM_ID/reconcile" \
  -H "authorization: Bearer $JWT" -H 'content-type: application/json' -d '{}'
```

```jsonc
{
  "problemId": "…",
  "posture": "report",
  "ranAt": "2026-08-15T…",
  "checked": 15,          // laws in the registry
  "divergent": 1,
  "acted": 0,             // always 0 under "report"
  "resolved": 0,          // open findings this run no longer derives
  "findings": [{
    "law": "ADR-0011:evidence-lifecycle",
    "rule": "evidence-void-terminal",
    "subjectType": "claim",
    "subjectId": "…",
    "affectedClaimId": "…",
    "detail": "stored VRF, but every supporting evidence row is voided …",
    "observed": "VRF",
    "action": "reported"
  }]
}
```

`checked: 15` counts the laws in the **registry**, not the laws this run could
decide. Six have detectors; the other nine are reported as unchecked by
[`GET /system/state`](#the-system-state-view). Never read a small `divergent` as
a clean ledger without looking at `uncheckedLaws`.

### Report-only is the default, and enforcement is not yours to enable

```bash
# Refused (422) unless the OPERATOR set RECONCILE_ENFORCE_ENABLED:
curl -sX POST "$API/problems/$PROBLEM_ID/reconcile" \
  -H "authorization: Bearer $JWT" -H 'content-type: application/json' \
  -d '{"posture":"enforce"}'
```

Two gates, deliberately: the request parameter **and** the server-side flag
([ADR-0027](../adr/0027-reconciliation-and-system-state.md)). The refusal matters
as much as the feature. A helpful implementation would downgrade to report-only
and return `200 { "acted": 0 }` — which a caller would reasonably read as *the
ledger was clean*. It is refused instead, and the refusal names the environment
variable.

### What enforcement does

| Divergence | Action | Why |
|---|---|---|
| The claim's own record does not support its status (`C2`, `ADR-0011:*`) | **demote to `OPN`** | Unsupported is not false |
| The claim's *support* is inadmissible (`VISION:methodic-doubt`, `VISION:contradiction`) | **quarantine** | The claim may be true; its justification is not usable |
| A cycle (`C5`) | **report only** | Every member is equally implicated |
| A law with no declared policy | **report only** | A detector can arrive before a decision does |

Three rules, because each is a way this could damage a ledger:

1. **`OPN`, never `RFT`.** A claim whose evidence was voided has lost its
   standing, not acquired a refutation. Writing `RFT` would assert something the
   record does not support.
2. **Quarantine says only what is true.** ADR-0014's quarantine means *unusable
   as a premise until resolved*. Demoting instead would make a claim about the
   claim that its record does not make.
3. **No action without a target.** Picking one claim out of a cycle is
   arbitrary; demoting all of them could empty a problem over a single bad edge.

A claim is acted on **once**, however many findings name it; demotion wins over
quarantine, because it subsumes it. Every action writes an audit row with
`systemActor: "reconcile"` and the causing law, and increments
`frame_conformance_findings_total{law, rule, action}`.

### Reading findings

```bash
curl -s "$API/problems/$PROBLEM_ID/conformance-findings?state=open" \
  -H "authorization: Bearer $JWT"
```

`state` is `open`, `resolved`, or `all` (default). The query schema is strict —
a parameter the handler cannot honour is refused, not ignored.

- **`observedAt` — first seen, and never bumped on re-observation.** "How long
  has this been wrong" is the question that separates a fresh bug from rot, and
  the only reason findings are persisted rather than returned and forgotten.
- **`resolvedAt` — set when a later run no longer derives the divergence.**
  Findings are **closed, never deleted**: the record that it happened is the
  point.

Re-running does not duplicate an open finding. The same divergence recurring
*after* it was resolved is a **new** finding with its own age.

> There is **no route that creates or deletes a finding.** The reconciliation run
> is the only writer, and `conformance_findings` is deliberately not a CRUD
> entity — a client able to delete a finding could erase the evidence of its own
> divergence.

---

## The system-state view

```bash
curl -s "$API/system/state" -H "authorization: Bearer $JWT"
```

Four sections in one authenticated, tenant-scoped call:

```jsonc
{
  "rules": [{ "id": "C2", "enforcedBy": "…", "detector": "…", "backstop": { "…": "…" },
              "refusals": 12, "openFindings": 1 }],
  "coverage": { "total": 15, "withDetector": 6, "withBackstop": 4,
                "fullBackstops": 0, "undetected": [...], "unbacked": [...] },
  "ledger": { "claims": { "ASR": 40, "VRF": 3 }, "quarantined": 0, "dirty": 2,
              "openSessions": [{ "frameSessionId": "…", "unreviewed": 5 }] },
  "divergence": { "openFindings": 1, "resolvedFindings": 4,
                  "byLaw": { "ADR-0011:evidence-lifecycle": 1 },
                  "oldestObservedAt": "…", "oldestAgeSeconds": 91240,
                  "uncheckedLaws": [...] }
}
```

The `coverage` block is the same one `GET /frame/laws` serves; the numbers above
are illustrative — the live response is the authority.

### Read zero findings correctly

**A clean ledger and an unchecked law both produce zero findings.** That is why
`coverage.undetected` and `divergence.uncheckedLaws` are published beside the
counts. Absence from `byLaw` means _unchecked_ for any law in `uncheckedLaws`,
and _clean_ only for the rest. "No divergence found" over a law nothing checks is
the same lie as a green test that asserts nothing.

### Other things it tells you

- **`rules[].refusals`** — how often each law has refused a write **in this
  process** (a restart resets it). A law whose refusals sit at flat zero over a
  long window is either genuinely unreachable or has rotted into a no-op.
- **`ledger.openSessions[].unreviewed`** — counted **per session against that
  session's own watermark** ([ADR-0022](../adr/0022-per-session-revalidation-and-derived-trust.md)).
  A session is *open* when it has neither a verdict nor a termination reason.

---

## Database backstops

`GET /frame/laws` reports, per law, whether a database constraint holds it
independently of the application:

```jsonc
{
  "id": "ADR-0003:claim-state-legality",
  "backstop": {
    "constraint": "claims_legal_frame_state",
    "scope": "partial",
    "note": "A logically exact translation of `isLegalClaimState` … The law's other two rules … are not held at all."
  }
}
```

**`fullBackstops` is the honest headline.** Four laws have a constraint — `C5`,
`ADR-0003:claim-state-legality`, `FRAME:problem-verdict`, and `C2`'s evidence
existence since ADR-0029 — and **not one of them is fully held by it**, so the
bare `withBackstop` count would read as more coverage than exists. A test asserts
every named constraint actually appears in `drizzle/`, so an invented
reassurance fails the build.

### The C2 evidence-existence trigger (ADR-0029)

For the evidence-existence half of C2, Postgres *prevents* rather than
reconciliation detecting: a deferred constraint trigger refuses a `VRF`/`DRV`
claim with no non-voided supporting evidence, and an `RFT` claim with nothing
contrary.

It is **strictly weaker than the application gate** and is documented as a
backstop, never as the enforcement. It checks existence — never the evidence
grade, the strength floor, or the verification record — because a second
authority on what counts as evidence, written in PL/pgSQL, would drift from the
first in a way TypeScript could never see. So these remain **detect-only**, and
reconciliation is still the only thing that finds them:

- a `VRF` claim with no verification record
- a `DRV` claim resting on `E:HEU` (real evidence, wrong grade)
- support below the claim's declared `minStrength`
- cycles, undisposed premises, quarantined premises

**If you write rows out of band** — fixtures, imports, ad-hoc scripts — insert
the claim and its evidence **in the same transaction**. The trigger is deferred
to commit precisely so that order works; it is a claim inserted *alone* at a
proved status that is refused.

**Existing deployments are not held hostage.** The check fires only when
`quality_status` is *becoming* gated, so legacy unsupported rows stay writable
and a correction (`→ OPN`) is never blocked.

---

## Scheduled reconciliation

Without a schedule, reconciliation only runs when a caller asks, so the window
between a bypass being written and anyone noticing is unbounded. The worker
([ADR-0029](../adr/0029-database-backstops-and-scheduled-reconciliation.md))
closes that:

```bash
RECONCILE_WORKER_ENABLED=1          # off by default
RECONCILE_WORKER_INTERVAL_MS=900000 # every 15 minutes
RECONCILE_WORKER_BUDGET=10          # problems per tick
```

Four things it will not do:

- **It will not enforce because it is a scheduler.** It reads
  `RECONCILE_ENFORCE_ENABLED` exactly as the route does. With that unset, an
  enabled worker reports and mutates nothing.
- **It will not run unbounded.** Each tick takes at most `BUDGET` problems and
  reports `skipped` — a silent cap would read as full coverage.
- **It will not starve a problem.** A round-robin cursor rotates over problems
  and wraps. *The cursor is in memory: a restart resumes from the beginning of
  the cycle rather than mid-cycle.*
- **It will not die quietly.** A failing tick increments
  `frame_reconcile_worker_runs_total{outcome="error"}` and is logged; one failing
  problem does not abort the pass.

A tick is also callable directly, for a one-off pass without enabling the loop:

```ts
import { reconcileTick } from "./src/application/frame/reconcile-worker.js";
const summary = await reconcileTick({ budget: 50 });
```

---

## Provenance lints in the sweep

Reconciliation asks whether stored state matches the record. Two sweep lints
([ADR-0033](../adr/0033-execution-provenance.md)) ask a question one step
earlier: **is there a record of the work at all?**

```jsonc
"unlinkedExecutionEvidence": ["ev-1", "ev-7"],
"canaryBatteries": { "absent": ["t-3"], "incomplete": ["t-9"], "failing": [] }
```

- **`unlinkedExecutionEvidence`** — `E:CMP`/`E:ENM` evidence naming no `trialId`.
  Those types assert a machine ran; without the link the ledger cannot say which
  run, and many rows behind one execution look identical to many rows behind
  none. Pass `trialId` when you file the evidence. Hand derivations (`E:PRF`),
  witnesses (`E:WIT`) and citations (`E:REF`, `E:RCL`, `E:AUT`) are **never**
  reported — they legitimately have no execution.
- **`canaryBatteries`** — trials whose verifier battery is `absent`,
  `incomplete` (one-directional) or `failing`. FRAME-VISION requires canaries in
  **both** directions: one known-good input the verifier must admit, one
  known-bad it must refuse.

**Both report only.** A gate would refuse back-dated evidence, imports and
citations; and the vision's inheritance rule — a battery-less verifier making
everything it proved `open` — would retroactively unsupport every trial ever
recorded. Record, measure, then decide.

**Expect your existing data in both lists.** Rows written before these fields
existed have no link and no battery, and that is the honest answer. Do not
backfill: a guessed link fabricates exactly the provenance the fields exist to
make truthful.

---

## Operating it

| | |
|---|---|
| **Enable enforcement** | `RECONCILE_ENFORCE_ENABLED=1` (default: off) |
| **Enable the scheduled worker** | `RECONCILE_WORKER_ENABLED=1` (default: off) |
| **Tick interval / budget** | `RECONCILE_WORKER_INTERVAL_MS=900000`, `RECONCILE_WORKER_BUDGET=10` |
| **Worker metrics** | `frame_reconcile_worker_runs_total{outcome}`, `frame_reconcile_worker_duration_seconds` |
| **Worker log event** | `reconcile.tick` (problems, skipped, findings, acted, durationMs) |
| **Finding metrics** | `frame_conformance_findings_total{law, rule, action}` |
| **Finding log event** | `conformance.finding` |
| **Audit rows** | `claim-audit-log`, `systemActor: "reconcile"` |

The detector is tested against eleven illegal states written with raw SQL
against real Postgres — around every gate, including several states no request
can produce — and a legally-built problem stays silent
([ADR-0028](../adr/0028-parity-guard-and-adversarial-bypass.md)). So enabling
enforcement is a defensible operator decision rather than a leap. Two things to
weigh before turning it on:

- It acts only on the **six** laws the derivation decides. The other nine are
  reported as unchecked and are unaffected either way.
- Apart from the C2 evidence-existence trigger, it **detects after the fact**:
  enforcement repairs rather than prevents.

A useful rate, once reconciliation runs on a schedule:

```promql
sum by (law) (rate(frame_conformance_findings_total{action!="reported"}[24h]))
```

Rising divergence with a flat refusal rate means writes are getting in around the
gates — check `claims.write_path` for `'direct'`.
