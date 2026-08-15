---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-15"
---

# Ledger provenance: who changed a claim, and did it come through the API?

This work is subject to the methodological caveats and commitments described in
[@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable
> reference should be taken for granted.

Back to [docs/README.md](./README.md) · [root README](../README.md) ·
ADR: [0026](./adr/0026-audit-completeness-and-conformance-derivation.md)

---

## The two questions this answers

1. **Who changed this claim?** — including when the answer is "nobody; the system
   did, and here is which law forced it".
2. **Did this row come through the API at all?**

Before v9.3.0 the first question had a hole exactly where the system acts, and
the second could not be asked.

---

## 1. Reading a claim's history

`GET /claim-audit-log?limit=200` and narrow by `claimId` client-side — the list
query schema is `.strict()` and declares no `claimId` filter, so a `?claimId=`
is refused as a parameter the handler cannot honour.

A claim's history now contains two shapes of row.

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
  "systemActor": "sweep",                     // what acted
  "law": "ADR-0011:evidence-lifecycle",       // why — resolvable at GET /frame/laws
  "reason": "enumeration sweep: every supporting evidence row is voided {…} — no admissible support remains",
  "metadata": { "causes": ["…"], "problemId": "…", "trigger": "sweep" },
  "changedAt": "2026-08-15T…"
}
```

> **Null fields are omitted from responses throughout this API.** An authored row
> has no `systemActor` key; a derived row has no `changedByAgentId` key. That
> absence is the answer, not a missing field.

### A quarantine change (ADR-0028)

Quarantine is a THIRD axis. ADR-0014 makes a quarantined claim *unusable as a
premise*, which is a fact about its epistemic standing, so a change to it is
recorded — on its own columns, not squeezed onto the others:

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

> Three paths were changing quarantine silently until v9.5.0 — the conflict gate,
> conflict resolution, and reconciliation's own quarantine action. The last was
> introduced by this plan two releases after it closed the identical hole for the
> sweep, and was found by a build-time guard rather than by review.

### The invariant you can rely on

**Exactly one actor is named.** Never both, never neither — held by the
`claim_audit_log_declares_one_actor` database constraint, not merely by
application code. A system actor is a *separate column* rather than a sentinel
`system` agent, and that choice is load-bearing: a derived demotion that
presented as an authored one would make the audit trail **worse than empty,
because it would be confidently wrong**.

Likewise `claim_audit_log_records_a_transition` holds that a row records a change
on at least one axis, so relaxing `new_state` to nullable cannot admit an audit
row that says nothing happened.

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

## 2. `writePath` — did this row come through the API?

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

### Why a trigger and not a default or an app-level stamp

Because **a writer that can set its own provenance provides none.** A column
default is overridden by an explicit value, so a direct writer could supply
`'api'` and launder the row. The `BEFORE` trigger overwrites whatever the row
carried with what the *session* can prove. An outside `UPDATE` re-stamps a row
that had arrived legitimately, so a row never claims a provenance its latest
write does not have.

### What it is not

**Diagnosis, not prevention.** It does not stop a direct write. It turns *"this
row is wrong"* into *"this row is wrong **and** did not come through the API"* —
the difference between a mystery and a diagnosis. Preventing the write is A9's
problem, and until then a `writePath` of `'direct'` on a row you did not expect
is a signal to investigate, not a guarantee that nothing worse happened.

### Reading it in the aggregate

```sql
SELECT write_path, count(*) FROM claims GROUP BY 1;
```

Anything other than `api` (or `null`, for rows predating v9.3.0) on a
production ledger means something wrote around the service.

---

## 3. The conformance derivation

`deriveConformance` ([src/domain/conformance.ts](../src/domain/conformance.ts))
asks the question the gates never do: *given what is stored right now, does the
record still support what the rows claim?*

```ts
import { deriveConformance, DETECTED_LAWS } from "./src/domain/conformance.js";

const findings = deriveConformance({
  claims, evidence, verifications, relationships, justificationSets, sessionAssessments,
});
// [{ law: "C2", rule: "claim-evidence-law", subjectType: "claim",
//    subjectId: "…", detail: "stored VRF, but …", observed: "VRF" }]
```

It is a **pure function** — record in, findings out, no database — and it has **no
route in front of it yet**. A5 (`POST /problems/{id}/reconcile`) is what executes
it against a live problem and records the results.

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
are enumerable** rather than left to be inferred from silence. Read a law's
absence from a finding set as *unchecked*, never as *clean* — `GET /frame/laws`
reports `coverage.undetected` for precisely this reason.

The nine are not decidable from the record alone: they govern the legality of a
*transition* (ADR-0003), the shape of a single write (falsifier admission, void
notes), or values derived from rows this derivation does not load.

### Why it shares the gates' predicates

The derivation calls `assertClaimEvidenceConsistency`,
`assertClaimVerificationConsistency`, `assertClaimDagAcyclic`,
`meetsMinStrength`, `quarantinedMembers` and `undisposedMembers` — the same
functions `crud/factory.ts` calls on the write path.

A detector that restated its gate's logic would drift from it, and **a detector
that disagrees with its gate is worse than no detector**: it either cries wolf on
legal rows or blesses illegal ones. Sharing one copy prevents that; A7's parity
guard is what will keep it prevented.

---

## 4. Database backstops: what is actually held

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

and in the summary:

```jsonc
"coverage": { "total": 15, "withDetector": 6, "withBackstop": 3, "fullBackstops": 0, "undetected": [...], "unbacked": [...] }
```

**`fullBackstops` is the honest headline.** Three laws have a constraint and
**not one of them is fully held by it**, so the bare `withBackstop: 3` would read
as more coverage than exists.

> **v9.2.0 got this wrong.** It published `backstop: false` for all fifteen laws.
> Three constraints had been in `drizzle/` the whole time. Claiming a gap that is
> partly closed is the same defect as claiming coverage that does not exist —
> both make the registry a worse guide than reading the source. See
> [ADR-0026 §3](./adr/0026-audit-completeness-and-conformance-derivation.md).

A test asserts every named constraint actually appears in `drizzle/`, so an
invented reassurance fails the build.
