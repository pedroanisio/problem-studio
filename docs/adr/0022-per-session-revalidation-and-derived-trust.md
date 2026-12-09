---
title: "ADR-0022: Per-Session Revalidation and Derived Agent Trust (v9.0.0)"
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

# ADR-0022: Per-Session Revalidation and Derived Agent Trust (v9.0.0)

| | |
|---|---|
| **Status** | Accepted — **BREAKING** (S6 removes writable fields) |
| **Date** | 2026-08-15 |
| **Scope** | `frame_sessions.revalidated_at`; the slate's review queue; the `Agent` write surface |
| **Plan** | [multi-agent-readiness-plan.md](../history/multi-agent-readiness-plan.md) steps S5–S6 |
| **Builds on** | [ADR-0013](./0013-attention-and-scale.md) (bounded review), [ADR-0014](./0014-contradiction-merge-and-the-flips.md), [ADR-0021](./0021-gate-serialization-and-mandatory-session.md) |

## 1. Two defects

**S5 — one session's sweep shrank everyone's review queue.** The sweep cleared
revalidation state problem-wide:

```ts
.set({ dirty: false, dirtiedAt: null }).where(eq(claims.problemId, problemId))
```

The slate's bounded review queue (critical ∪ dirty ∪ quarantined) reads that
flag, so agent A's sweep silently emptied agent B's queue. Safety survived —
B's disposition was still `unreviewed` and the use gate still blocked premise
use — but ADR-0013's guarantee degraded from *"every claim dirtied since **your**
last revalidation"* to *"since **anyone's**"*, and nothing told B it had happened.

**S6 — agent trust was a hand-typed number.** `trustScore`, `totalAssertions`,
`confirmedAssertions`, `refutedAssertions` and `disputedAssertions` were
writable inputs that **nothing in the codebase ever computed**. Outside the
schema their only occurrence was the optional input validator. That contradicts
`PURPOSE.md` directly: *"anything a person would be tempted to type by hand … is
derived from the records beneath it, so it cannot drift."* Under one agent nobody
notices; under N, differential agent trust is the entire point.

## 2. S5 — the decision: a per-session watermark

**Decision D1 resolved: a watermark, not per-session dirty rows.** Per-session
rows cost O(sessions × claims) and store what a single timestamp comparison
already answers.

Three facts that used to be one:

| Field | Meaning | Who clears it |
|---|---|---|
| `claims.dirty` | problem-level "unsettled since the last sweep" | any sweep — **unchanged**, so existing readers are unaffected |
| `claims.dirtiedAt` | **when** the claim last changed | nobody — it is now monotonic |
| `frame_sessions.revalidatedAt` | this session's watermark | only that session's own sweep |

A claim is dirty **for a session** when `dirtiedAt >= revalidatedAt`, with
`startedAt` as the fallback before the session has ever swept. `critical` and
`quarantined` stay unconditional: they are properties of the claim, not of who
is looking.

### The millisecond problem, and why the watermark is offset

Timestamps have millisecond resolution, so a change landing in the same
millisecond as a sweep is ambiguous — and the two errors are not symmetric:
re-showing a revalidated claim costs one look, hiding a changed one is the
defect. The sweep therefore places its watermark **one millisecond past the
newest change it actually revalidated**, making "covered by my sweep" strictly
decidable, and the comparison uses `>=`.

A related trap cost a debugging cycle and is worth recording: Drizzle returns
`Date` objects, and `String(date)` renders them **without milliseconds**. The
first implementation compared `String(...)`-derived values and silently
truncated both sides to whole seconds, which made the watermark useless while
every test that did not race the clock still passed.

### The bound this accepts

A session's queue is the changes since **it** opened. A claim changed before the
session started is not queued for it.

That is a deliberate narrowing, and it is safe because the queue is a
**priority hint, not the safety property**: such claims still load `unreviewed`,
and the use gate (ADR-0021) refuses any write that leans on them. You may
inherit the record without reviewing all of it; you may not lean on any part
without reviewing that part.

## 3. S6 — the decision: derive the counters, refuse to invent the score

The four counters are derived on read from the agent's own claims:

| Counter | Derivation |
|---|---|
| `totalAssertions` | claims authored by the agent |
| `confirmedAssertions` | those in `VRF` or `DRV` |
| `refutedAssertions` | those in `RFT` |
| `disputedAssertions` | those `quarantined` by an unresolved contradiction (ADR-0014) |

The state sets are **taken from laws already in the codebase**, not invented:
`VRF`/`DRV` is exactly the pair the Verification Law gates
(`enforceClaimEvidenceLaw`, `enforceMinStrength`); quarantine is ADR-0014's mark.
They are computed in one grouped query per page, never one query per row, and the
list and item views return the same values.

**`trustScore` is deliberately NOT derived.** A score requires a *policy* — how
much a refutation weighs against a confirmation — and that is an operator
decision, not a computation. Inventing a weighting here would itself be an
asserted-not-derived value: the exact defect this ADR removes. The plan's own
stop condition for S6 says so. It is therefore reported **absent (`null`)** and
documented as not-yet-derived, per PURPOSE's "gaps are surfaced, not hidden".

**This is the one part of S5–S6 that is not finished, and it is blocked on a
decision only the operator can make.** The counters it would be computed from
are complete and correct today.

## 4. Migration

**One additive nullable column. No backfill.**

```sql
ALTER TABLE "frame_sessions" ADD COLUMN "revalidated_at" timestamp with time zone;
```

Existing sessions have a null watermark and fall back to `startedAt` — which for
a long-running session means its first slate after upgrade may list more claims
than before. That is the correct direction (over-report, never under-report) and
resolves on its first sweep.

### What breaks

| If you… | Result | Fix |
|---|---|---|
| `POST`/`PATCH /agents` with `trustScore` or any assertion counter | `422 validation_failed` | Remove the field. The counters are derived; the score is absent by design. |
| Read `agent.trustScore` | always `null` | Use the four counters, or set a weighting policy and open a follow-up. |
| Read `agent.*Assertions` | now reflects reality instead of whatever was typed | Nothing — this is the fix. |
| Read `claim.dirty` | unchanged | — |
| Read `claim.dirtiedAt` | no longer nulled by a sweep | It is "when it last changed", not a flag. |
| Read a session slate | `reviewQueue` is now session-relative | Nothing; it is strictly more correct. |

## 5. Consequences

**Positive**

- A sweep can no longer empty another session's review queue.
- Agent trust counters cannot drift from the record, because nobody maintains them.
- `claims.dirty` keeps its meaning, so nothing outside the slate had to change.

**Negative / accepted**

- **Breaking**: five fields left the `Agent` write surface (hence v9.0.0).
- A session does not inherit changes made before it opened (§2).
- `trustScore` is null until a policy exists (§3).
- Deriving counters costs one extra grouped query per agent read.

## 6. What remains

S7 (claim leases) and S8 (an agent-facing event feed) are untouched. Leases are
what stop two agents doing the same expensive trial; the feed is how an agent
learns its dispositions went stale without re-reading a whole slate.
