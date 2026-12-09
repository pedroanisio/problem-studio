---
title: "ADR-0021: Gate Serialization and the Mandatory Acting Session (v8.0.0)"
status: accepted
date: "2026-08-14"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-14"
---

# ADR-0021: Gate Serialization and the Mandatory Acting Session (v8.0.0)

| | |
|---|---|
| **Status** | Accepted — **BREAKING** |
| **Date** | 2026-08-14 |
| **Scope** | Every gated write on the CRUD surface; `justification_sets` and `claim_relationships` gain `frame_session_id`. |
| **Plan** | [multi-agent-readiness-plan.md](../history/multi-agent-readiness-plan.md) steps S3–S4 |
| **Builds on** | [ADR-0020](./0020-optimistic-concurrency-contract.md) (row-level OCC), [ADR-0012](./0012-justification-sets.md), [ADR-0013](./0013-attention-and-scale.md), [ADR-0017](./0017-premise-gate-completeness.md) |

## 1. Two defects, both invisible

**S3 — an invariant satisfied by timing.** Every request already runs inside one
transaction (`withTenant` → `db.transaction`), so the gates were never
*un*-transactional. What was missing is mutual exclusion. Two concurrent writes
to the same problem each read the justification graph, each find themselves
acyclic, and each commit. The writes touch **different rows**, so ADR-0020's
row-level OCC cannot see it — neither ETag is stale.

Reproduced against real Postgres before the fix: two justification sets, `A ← B`
and `B ← A`, submitted concurrently, both returned `201`. The ledger held a cycle
it would refuse from any single writer.

**S4 — a rule you could skip by omitting a field.** `enforceDispositionGate`
opened with:

```ts
if (frameSessionId == null || members.length === 0) return;
```

So a premise-bearing write that declared no session was simply **ungated**. Under
one operator that is a self-discipline question. With N agents it is a hole: one
agent omitting an optional field lifted "use forces disposition" for everyone,
because the premise it leaned on had been disposed by nobody. The field was also
transient — consumed for gating, then dropped — so the ledger could not even say
which session had leaned on what.

## 2. The decisions

### S3 — lock the problem, do not raise the isolation level

Before the gate reads, the write takes `SELECT id FROM problems WHERE id = $1 FOR
UPDATE`. The lock is held to commit, so a second writer blocks, then reads the
truth and is refused **on the merits**.

**The serialization domain is the problem**, because that is where the invariants
live (claim DAG, justification acyclicity, premise gates). Concurrent work on
different problems is unaffected — pinned by a test, because a global lock would
pass every correctness assertion while destroying throughput.

**This departs from the plan, which said "serializable transactions."** The
reasoning:

| | SERIALIZABLE | Problem row lock |
|---|---|---|
| Failure mode | loser **aborted** (40001), must retry | loser **waits**, then is refused for a nameable reason |
| Client burden | every caller needs a retry loop | none |
| False positives | SSI can abort transactions that would have been fine | none |
| Cost | retry storms under load (plan risk R2) | one row lock per gated write |

An epistemic ledger should refuse for a reason it can state. "You lost a
serialization race, try again" is not a reason about the problem; "this edge
would close a cycle" is. The plan document's own rule — *if the plan and the code
disagree, fix the plan* — applies, and the plan has been corrected.

Serialization failures are still mapped: Postgres `40001`/`40P01` now become
`version_conflict` (`retryable: true`, `reread_retry`) instead of a 500, so a
deployment that runs at a higher isolation level, or hits a deadlock, tells the
agent something it can act on.

### S4 — the acting session is required, and recorded

A premise-bearing write must name the session doing the leaning:

- **`POST`/`PATCH /justification-sets`** — always premise-bearing.
- **`POST`/`PATCH /claim-relationships` where `type = depends_on`** — ADR-0012
  derives an implicit justification set from exactly these edges.

`contradicts`, `implies` and `supports` stay ungated and record no session.
Requiring a disposed premise to record a contradiction would make quarantine
inescapable — ADR-0017's reasoning, unchanged.

`frame_session_id` is now **persisted** on both tables, so the record answers
"which session leaned on this claim?" instead of discarding the answer.

**Scope: premise-bearing writes only** (plan decision D2). `POST /claims`,
evidence and verifications are untouched — asserting a claim is not leaning on
one.

## 3. The refusal, and why it reuses `dispose_claim`

A session-less premise write is refused with `law: VISION:methodic-doubt`,
`violations[].rule: session-required`, `remediation.action: dispose_claim`.

`frameSessionId` in the remediation became **optional**, and its absence is
itself the instruction:

- **present** → dispose these claims in that session, replay;
- **absent** → the write named no session, so declare one and dispose them there.

No new remediation action was added. An agent already branching on
`dispose_claim` needs no new branch — only to notice which case it is in. Adding
`declare_session` would have forced every consumer to learn a verb for what is
the same move.

## 4. Ordering, and a consequence worth naming

Gate order is unchanged: premise gate (quarantine → disposition) **before** the
structural DAG check.

The consequence: a session-less write that would ALSO close a cycle reports
`session-required` first, and only reports the cycle after the agent declares a
session and retries. Two round trips where one would do, and the first
remediation does not lead to success.

This is a known cost, accepted to keep S3/S4 minimal. Reordering so terminal
refusals (`abandon`) outrank remediable ones is a real improvement and a separate
decision — it changes the refusal a caller sees for unrelated writes. Recorded as
future work rather than smuggled in here.

## 5. Migration

**Additive and nullable. No backfill. No snapshot required.**

```sql
ALTER TABLE "claim_relationships" ADD COLUMN "frame_session_id" text;
ALTER TABLE "justification_sets"  ADD COLUMN "frame_session_id" text;  -- FK → frame_sessions
```

The plan called for a three-phase add → backfill → tighten. **The tightening
phase was dropped deliberately.** A `NOT NULL` constraint would require inventing
a session for every row written before the requirement existed — fabricating
provenance is precisely the PALS's Law failure the plan's own stop condition
named. The requirement therefore lives in the **gate** (all new writes) rather
than in the **constraint** (all rows, including history). Existing rows keep a
null session and are honest about it.

### What breaks, and what to do

| If you… | Result | Fix |
|---|---|---|
| `POST /justification-sets` without `frameSessionId` | `422 session-required` | Open a session, dispose each member `accepted`, resend with `frameSessionId`. |
| `POST /claim-relationships` with `type: depends_on` and no session | `422 session-required` | Same. |
| `PATCH` either, changing members/type/target | `422 session-required` | Same. |
| Read a `JustificationSet` or `ClaimRelationship` | now carries `frameSessionId` | Optional field; null on old rows and on `contradicts`. |
| Anything else | unchanged | — |

## 6. Consequences

**Positive**

- The cycle race is closed, proved against real Postgres, and different problems
  still write concurrently.
- "Use forces disposition" can no longer be opted out of.
- The ledger records which session leaned on which premise.
- Serialization failures became actionable instead of 500s.

**Negative / accepted**

- **Breaking**: two write paths gained a required field (hence v8.0.0).
- A gated write costs one extra row lock; writers to the same problem serialize
  for the duration of the gate.
- The lock guards problem-scoped invariants only. A hypothetical cross-problem
  invariant would need a different mechanism; none exists today.
- The refusal-ordering cost in §4.

## 7. What this still does not do

Per-session `dirty` (S5) is unchanged: a sweep still clears revalidation state
across the whole problem, so one session's sweep still shrinks another's review
queue. That is the next step, and this ADR does not address it.
