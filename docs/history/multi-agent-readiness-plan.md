---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code (adv-planning skill)"
  date: "2026-08-14"
---

# Multi-Agent Readiness Plan

> **Status: COMPLETE — S1/S2 (v7.5.0), S3/S4 (v8.0.0), S5/S6 (v9.0.0),
> S7/S8 (v9.1.0).** All eight steps have shipped. One sub-item of S6 remains
> deliberately unbuilt: `trustScore` awaits operator decision **D5**. Two
> decisions stay open (D4, D5); neither blocks concurrent work. Every finding below was read out of the code and carries a `file:line`.
> The **Execution Ledger** at the bottom, not this banner, is the source of truth
> for progress.

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

## Problem

FRAME's domain model is already multi-agent. Its write path is not.

Agent identity is first-class, every epistemic write is agent-attributed, and
session disposition is per-session by construction — so two agents already get
independent epistemic frames over one shared ledger. But the HTTP write path has
no optimistic concurrency control, every FRAME gate is a read-then-write under
default isolation, and the one rule that prevents inherited assumption
(`use forces disposition`) is opt-in.

Under one operator none of this fires. Under N concurrent agents, all of it does,
and the failures are **silent** — the `version` column still increments, so a
clobbered write leaves an audit trail that looks intact.

**Cost of inaction.** The single behaviour FRAME exists to prevent — leaning on a
record you have not verified — becomes reachable through a race rather than
through a rule violation. That is worse than the gap it replaces, because no
refusal envelope names it.

**Success outcome.** N concurrent single-agent sessions can write to one problem
without silent loss, without a gate being satisfied by timing, and without one
agent's sweep degrading another's review queue.

---

## Scope

**In scope** — the write path and the session/agent invariants around it:

| Zone | Paths |
|---|---|
| `z-crud` | `src/application/crud/**` |
| `z-middleware` | `src/generated/middleware/**` |
| `z-frame` | `src/application/frame/**` |
| `z-schema` | `src/generated/db/**`, `drizzle/**` |
| `z-tests` | `test/**` |
| `z-docs` | `docs/**` |

**Not in scope**, and why:

- **Shared/multi-agent sessions.** A session is one agent's epistemic frame
  ([schema.ts:1462](../../src/generated/db/schema.ts#L1462) — `frameSessions.agentId`
  is a non-null single FK). Multi-agent means *N concurrent single-agent sessions
  over one problem*. Collapsing agents into one session would destroy the
  clean-slate property that `FRAME-VISION.md` is built on. Not a gap — a boundary.
- **Frontend / UX.** Out of scope for this repository per `PURPOSE.md`.
- **Cross-tenant collaboration.** Tenancy isolation is a separate axis.

---

## What is already built — do not rebuild

Verified at `7b9751e`. These are the reasons the remaining work is small.

| Capability | Evidence |
|---|---|
| Agent is first-class (identity, model, type, status) | [schema.ts:558](../../src/generated/db/schema.ts#L558) |
| ~20 agent-attribution columns across epistemic tables | `claims.agentId` [621](../../src/generated/db/schema.ts#L621), `evidence.addedByAgentId` [841](../../src/generated/db/schema.ts#L841), `verifications.verifiedByAgentId` [1121](../../src/generated/db/schema.ts#L1121), `claimAuditLog.changedByAgentId` [1439](../../src/generated/db/schema.ts#L1439) |
| Disposition is **per-session**, unique on `(session, claim)`, default `unreviewed` | [schema.ts:1496](../../src/generated/db/schema.ts#L1496) |
| Slate joins live epistemic state with *this session's* disposition | [slate.ts](../../src/application/frame/slate.ts) |
| Contradiction quarantines both parties and cascades dirty | `raiseConflict`, `src/application/crud/factory.ts` |
| Conflict resolution is an explicit act, recorded on the edge | [conflicts.ts](../../src/application/frame/conflicts.ts) |
| Event outbox + webhook delivery exist (38 `enqueueEvent` sites) | `src/generated/outbox.ts` |
| Tenancy, RBAC, per-agent API keys, idempotency | `src/generated/middleware/` |

Trust scores and per-session dispositions are meaningless in a single-agent
system. The model was designed for this; only the plumbing is missing.

---

## Work items

Eight steps. Ordering is by *silent-failure severity*, not by size — S1–S3 remove
the failure modes that leave no trace. S7–S8 are only meaningful once S1–S3 land.

### S1 — Wire optimistic concurrency into the CRUD factory · **M** · ✅ DONE (v7.5.0)

**The defect.** [concurrency.ts](../../src/generated/middleware/concurrency.ts)
exported `readIfMatch`, `ensureMatch`, `writeETag` with **full unit coverage**
and **zero call sites**. Tested dead code — the most expensive kind, because it
reads in review exactly like a working guard. The generic PATCH therefore could
not fail on concurrency: it bumped `version` unconditionally, so two agents
patching one row got two `200`s and one lost write.

**Shipped.** `If-Match` is read after the idempotency replay short-circuit and
adjudicated against the fetched row **before any gate runs**; `ETag` is emitted
on create, get and update; `DELETE` takes the same precondition. A resource with
no `version` column answers `412` rather than ignoring a precondition it cannot
evaluate. See [ADR-0020](../adr/0020-optimistic-concurrency-contract.md) for the
two ordering constraints and why each is load-bearing.

**Correction to this plan, recorded rather than quietly edited.** The plan
claimed a body-supplied `version` was "silently discarded". It was not. Entity
update schemas are `z.object(shape).strict().partial()` and `version` is not in
the shape, so a body-supplied `version` was already refused with `422`
([entities.ts:293](../../src/application/crud/entities.ts#L293)). The first red test
run proved it — that assertion passed before any code changed. Only the
*header* path was broken. The plan overstated the defect; the code was right.

**Verified.** `test/routes/crud-occ.test.ts` (16), plus the integration seams in
`test/routes/crud-occ-integration.test.ts` (7) and the served-contract assertions
in `test/routes/occ-openapi-contract.test.ts` (5).

---

### S2 — Retrofit the hand-rolled If-Match handler · **XS** · ✅ DONE (v7.5.0)

`ResolveQuestion.ts` parsed `If-Match` inline and guarded on
`Number.isInteger(Number(raw))`. `Number("not-an-etag")` is `NaN`, so the guard
was `false` and a **malformed header skipped the check entirely** — the write
proceeded unchecked. The red run confirmed it: the question resolved anyway.

That is worse than the S1 defect and it is the argument for the rule this step
establishes: divergence *is* the defect. A second implementation of a grammar is
a second grammar, and the weaker one wins silently.

**Shipped.** The inline parser is deleted; the route uses the shared helper and
emits an `ETag`. `test/architecture/occ-single-implementation.test.ts` fails the
build if any source file outside `concurrency.ts` reads `If-Match`, hand-rolls
the ETag grammar, or writes the `ETag` header — and its patterns were checked
against the pre-fix source to confirm they actually catch it.

---

### S3 — Mutual exclusion around read-then-write gates · **M** · ✅ DONE (v8.0.0)

**The defect.** No `SERIALIZABLE`, no `SELECT … FOR UPDATE` anywhere in `src`;
only two default-isolation wrappers in [db.ts:25](../../src/generated/db.ts#L25).
`enforceUseGate`, `enforceMinStrength`, and `enforceJustificationAcyclicity` all
read state, decide, then write.

Two concurrent justification-set writes can each be acyclic in isolation and
jointly form a cycle. The acyclicity invariant is therefore satisfied by timing,
not by the system.

**Do.** Run each gated write inside one serializable transaction covering the
check *and* the write. Map serialization failures onto the existing
`version_conflict` envelope so agents get a `retryable` refusal instead of a 500.

**Shipped — and NOT as the plan wrote it.** The premise above was half wrong:
every request already runs inside one transaction (`withTenant` → `db.transaction`),
so the gates were never *un*-transactional. What was missing was mutual exclusion.

A gated write now takes `SELECT id FROM problems WHERE id = $1 FOR UPDATE`
**before** the gate reads. **A per-problem lock was chosen over `SERIALIZABLE`**:
serializable aborts the loser (40001) and pushes a retry loop onto every caller,
where the lock makes the loser wait and then receive a refusal that names the
actual problem (`justification-acyclic`, `law: C5`). An epistemic ledger should
refuse for a reason it can state. Serialization failures are still mapped
(40001/40P01 → `version_conflict`, retryable) for deployments that raise
isolation or hit a deadlock. Full reasoning: [ADR-0021 §2](../adr/0021-gate-serialization-and-mandatory-session.md).

**Proved against real Postgres, not pg-mem** (which parses `FOR UPDATE` and
implements no locking, so a pg-mem proof would be theatre). Before the fix, two
concurrent sets `A ← B` and `B ← A` both returned `201` and left a cycle; after,
`[201, 422]`. `test/integration/gate-serialization.postgres.test.ts` also pins
that the lock genuinely blocks, and that different problems still write
concurrently.

**Risk R4 materialized as predicted** — 27 tests failed on the first full run
after S3+S4. None were latent ordering bugs; all were the S4 contract change.

---

### S4 — Make session declaration mandatory on premise-bearing writes · **M** · ✅ DONE (v8.0.0)

**The defect.** The comment above `enforceUseGate` states it plainly:
*"Session-less writes are ungated: the rule is session-relative."*
`frameSessionId` appears on exactly **two** tables — `session_assessments`
([1501](../../src/generated/db/schema.ts#L1501)) and `trials`
([1783](../../src/generated/db/schema.ts#L1783)). Claims, evidence, verifications
and justification sets carry `agentId` but no session FK.

So `use forces disposition` — the rule that stops continuity of memory becoming
continuity of assumption — can be skipped by omitting a field. One careless agent
removes the guarantee for every other agent on the ledger.

**Do.** Add `frame_session_id` to the epistemic write tables; require it on write;
extend `enforceUseGate` to every premise-bearing write, not only justification
sets. Emit the existing `unreviewed-premise` refusal with the claim ids to review.

**Shipped.** `enforceDispositionGate` no longer returns early on a null session;
a premise-bearing write is refused with `rule: session-required`,
`remediation.action: dispose_claim`. `frameSessionId` is now **persisted** on
`justification_sets` and `claim_relationships` (it was transient — consumed for
gating, then dropped, so the ledger could not say who leaned on what).

**Scope: premise-bearing writes only** — decision **D2 taken as the narrower
option**. Justification sets always; `depends_on` edges because ADR-0012 derives
an implicit set from exactly those. `contradicts` stays ungated and stores no
session (gating it would make quarantine inescapable — ADR-0017 unchanged).
`POST /claims`, evidence and verifications are untouched: asserting a claim is
not leaning on one.

**Migration — the tightening phase was dropped deliberately.** The plan called
for add → backfill → `NOT NULL`. A `NOT NULL` would require inventing a session
for every pre-8.0.0 row, and fabricating provenance is exactly the PALS's Law
failure this step's own stop condition named. The requirement therefore lives in
the **gate** (all new writes), not the **constraint** (all rows, including
history). Old rows keep a null session and are honest about it.

**Consequence of that choice: risk R3 never materialized.** No backfill, no
snapshot, no orphaned rows — the migration is purely additive and nullable.

**Known cost, recorded not hidden:** the premise gate still runs before the
structural DAG check, so a session-less write that would *also* close a cycle
reports `session-required` first and the cycle only after a retry. Reordering so
terminal refusals outrank remediable ones is a separate decision — see Future
work.

---

### S5 — Make `dirty` per-session · **M** · ✅ DONE (v9.0.0)

**The defect.** [sweep.ts:305-308](../../src/application/frame/sweep.ts#L305-L308)
clears dirty `WHERE problem_id = ?` — for **everyone**. Agent A's sweep erases the
flags that would have put those claims into agent B's bounded review queue
([slate.ts:93](../../src/application/frame/slate.ts#L93)).

Safety survives: B's disposition is still `unreviewed`, so the use gate still
blocks premise use. What degrades is the *proactive* queue. The vision's
guarantee — "every claim dirtied since the last session" — silently becomes
"since anyone's last session," which is a different and weaker promise.

**Do.** Move revalidation state to a per-session watermark (or per-session dirty
rows). A sweep clears dirty for the sweeping session only.

**Shipped. Decision D1 resolved: a watermark, not per-session rows** — rows cost
O(sessions × claims) to store what one timestamp comparison answers.

Three facts that used to be one: `claims.dirty` keeps its problem-level meaning
(so no reader outside the slate changed), `claims.dirtiedAt` became **monotonic**
(the sweep no longer nulls it), and `frame_sessions.revalidatedAt` is the
per-session watermark advanced only by that session's own sweep. The queue is
now `critical ∪ quarantined ∪ (dirtiedAt >= my watermark)`.

**Two implementation notes worth keeping.** The sweep places its watermark one
millisecond *past* the newest change it revalidated, because millisecond
resolution makes a same-instant change ambiguous and the errors are asymmetric
(re-showing costs a look; hiding is the bug). And `String(dateObject)` renders
**without milliseconds** — the first cut compared `String(...)` values, silently
truncated both sides to whole seconds, and every test that did not race the
clock still passed. Both are recorded in
[ADR-0022 §2](../adr/0022-per-session-revalidation-and-derived-trust.md).

**Accepted bound:** a session's queue is the changes since it opened. Older
claims are not hidden — they load `unreviewed` and the premise gate refuses
writes that lean on them. The queue is a priority hint; the gate is the safety
property.

---

### S6 — Derive the agent trust counters · **S** · ✅ DONE, except one blocked sub-item (v9.0.0)

**The defect.** `trustScore`, `totalAssertions`, `confirmedAssertions`,
`refutedAssertions` are **writable inputs**
([entities.ts:344-347](../../src/application/crud/entities.ts#L344-L347)) and nothing
in the codebase ever computes them. Outside the schema, the only occurrence is the
optional input validator.

This contradicts `PURPOSE.md`'s "derived, not asserted" commitment head-on.
Under one agent nobody notices. Under N, differential agent trust is the entire
point — and it is currently a hand-typed number.

**Do.** Derive the counters from claims, verifications and disputes. Remove them
from the write surface; serve them as derived fields.

**Shipped for the four counters.** `totalAssertions`, `confirmedAssertions`
(`VRF`/`DRV`), `refutedAssertions` (`RFT`) and `disputedAssertions` (quarantined,
ADR-0014) are derived on read in one grouped query per page, and refused on
`POST`/`PATCH` with 422. The state sets are taken from laws already in the
codebase — `VRF`/`DRV` is exactly the pair the Verification Law gates — rather
than invented. They are states, not running totals: resolving a conflict lowers
`disputedAssertions`.

**`trustScore` is BLOCKED, and the stop condition is why.** This step's own stop
condition reads: *"The trust formula requires a policy decision (weighting
refutations against confirmations) → halt-and-escalate; a weighting invented by
the agent would itself be an asserted-not-derived value — the exact defect being
fixed."* It fired. A count is a computation; a score is a policy.

So `trustScore` was **removed from the write surface** (it can no longer be a
hand-typed lie) and is **reported `null`** with the reason, per "gaps are
surfaced, not hidden". The inputs it would be computed from are complete and
correct today — only the weighting decision is missing.

> **OPERATOR DECISION NEEDED (D5).** Set the weighting policy and this becomes a
> one-function change.

---

### S7 — Claim leases · **L** · ✅ DONE (v9.1.0)

Nothing prevents two agents running the same expensive trial simultaneously —
the exact duplicate work FRAME exists to eliminate. `resumptions` handles
*sequential* handoff, not concurrent participation.

**Do.** A short-lived, renewable, auto-expiring lease on a claim or direction,
held by a session. Advisory: a lease is a coordination signal, never an
authorization boundary — expiry must never orphan work.

**Shipped.** `POST /leases` (acquire/extend), `/renew`, `/release`,
`GET /problems/{id}/leases`. A contended acquire returns `409 lease_held`
(`ER:LSE`, new class) naming holder and expiry, `retryable`, remediation
`wait_retry` with `retryAfter` = seconds until it frees. It reuses the existing
`wait_retry` action — the move really is "wait, then retry", and a new verb would
have made every consumer learn a synonym.

**The invariant is negative, so it is pinned mechanically.** "No write path
consults a lease" fails nothing on the day someone adds the first consultation,
and the slide from advisory to permission is gradual with every step looking
reasonable. `test/architecture/leases-are-advisory.test.ts` fails the build if
any module but `frame/leases.ts` touches the table, asserts `crud/factory.ts`
never mentions leases, and its patterns were checked against a simulated
consultation to prove they catch one.

Held by a **session** (an agent may run several); **one row per subject** so a
holder's re-acquire is idempotent; expiry evaluated **on read** so there is no
reaper to fail and a dead holder cannot strand a subject; TTL default 900s,
ceiling 21600s, because a lease long enough to forget is a lock.

---

### S8 — Agent-facing event feed · **M** · ✅ DONE (v9.1.0)

The outbox pushes to external URLs. There is no path by which agent B learns "a
claim you accepted just went dirty." Without it, per-session dispositions go
stale and agents re-read the whole slate to find out.

**Do.** A pull feed, scoped to a session, of events touching claims that session
has disposed. Reuse the outbox; do not add a second event spine.

**Shipped.** `GET /frame-sessions/{id}/feed` — a pull feed over the **existing**
outbox (no second spine), scoped to the claims that session disposed. Keyset
cursor on `(occurredAt, id)` because two events can share a millisecond; an empty
poll does **not** advance the cursor, so idling cannot skip one; an unknown
cursor is a `422` rather than a silent restart (restarting replays everything,
skipping loses everything). `watchedClaims` makes an empty feed legible.

The event→claim extractor is exported and unit-tested per arm, because it is
wrong silently in both directions. The subtlety: `payload.id` is a claim id
**only** on `Claim*` events — on `EvidenceCreated` it is the evidence's own id,
and reading it as a claim would scope the feed to rows matching no disposition
and hide the event entirely.

---

## Acceptance criteria

The plan is complete when all of the following hold:

1. Two concurrent PATCHes to one row cannot both succeed. — `npm test`
2. Two concurrent gated writes cannot jointly violate an invariant either gate
   enforces individually.
3. No premise-bearing write reaches persistence without a declared session.
4. A sweep in one session does not alter another session's review queue.
5. Agent trust counters are not settable through the API.
6. `npm run lint`, `npm test` (194 test files), and `npm run check:docs` pass.
7. Coverage holds the operator-mandated **90 %** floor on all four metrics
   (`vitest.config.ts:28-34`). — `npm run test:coverage`
8. `npm run check:db-generate` confirms migration idempotency.

---

## Risks

| # | Risk | Sev | Likelihood | Mitigation |
|---|---|---|---|---|
| R1 | Turning on OCC breaks existing clients that never sent `If-Match` | medium | likely | Absent header stays an unconditional update — this is the module's documented contract, not a concession. Only body-supplied versions change behaviour. |
| R2 | Serializable isolation causes retry storms under load | medium | possible | Map serialization failure to the existing `version_conflict` class with `retryable: true`; the agent contract already dispatches on it. Measure before tuning. |
| R3 | Making `frame_session_id` NOT NULL orphans existing rows | high | almost-certain | Three-phase: add nullable → backfill from `agentId` + time window → tighten. Never tighten in the same migration as the add. |
| R4 | S3 surfaces latent ordering bugs and blows the step open | medium | likely | Expected. Land S3 behind its own branch; if the blast radius exceeds the step, split rather than push through. |
| R5 | Coverage floor (90 % branches) blocks merge on new error paths | medium | likely | Every new refusal path needs a targeted test in the same commit. Branch coverage sits near the floor already. |
| R6 | Leases get treated as authorization | high | possible | Documented as advisory in S7 and enforced by test: an expired lease never blocks a write. |

---

## Open decisions

| # | Decision | Status |
|---|---|---|
| D1 | Per-session dirty as a watermark timestamp vs. per-session dirty rows | **OPEN** — decide at S5. Watermark is cheaper; rows are more precise. |
| D2 | Whether S4's session requirement applies to `POST /claims` or only to premise-bearing writes | **DECIDED (S4): premise-bearing only.** Justification sets + `depends_on`. Asserting a claim is not leaning on one. |
| D3 | ADR required per step, or one ADR for the whole concurrency posture | **DECIDED: one ADR per shipped pair.** ADR-0020 (S1/S2), ADR-0021 (S3/S4). Each pair is one coherent contract change. |
| D5 | The `trustScore` weighting policy — how much does a refutation weigh against a confirmation? Does an unresolved dispute count against an agent? Does recent work count for more? | **OPEN — operator only.** S6's stop condition forbids an agent inventing this. The four counters are derived and correct; `trustScore` reads `null` until the policy exists. |
| D4 | Should terminal refusals (`abandon`, e.g. a cycle) outrank remediable ones (`dispose_claim`) in gate order? | **OPEN** — surfaced by S4. Today a session-less cycle write costs two round trips and the first remediation does not lead to success. Changing it alters the refusal callers see for unrelated writes, so it is its own decision. |

Decisions D1–D3 are agent-decidable except D3, which changes documentation policy.

---

## Execution ledger

**Update this table every session.** One row per session, appended. Do not
rewrite history — a step that regressed gets a new row, not an edited one.

| Date | Session | Step(s) | Status | Commit | Notes |
|---|---|---|---|---|---|
| 2026-08-14 | plan-open | — | Plan authored at `7b9751e`. No code changed. | — | Findings verified by reading the code; nothing executed. |
| 2026-08-15 | sdk-sync + polish | — | SDK re-pinned to API **9.1.0**; polish pass. | *(uncommitted)* | Served 9.1.0 from the working tree on a free local port and ran `spec-sync --origin=… --source-ref=uncommitted-working-tree`, then `pnpm gen` (189 schemas + types). The regenerated contract confirms the API-side work end to end: `AgentCreate` no longer accepts `trustScore`, `Agent` (read) carries the derived counters, `JustificationSet`/`ClaimRelationship` carry `frameSessionId`, and `Lease`/`FrameSessionFeed` exist. Two SDK acceptance assertions encoded the superseded 7.4.1 contract and were inverted with rationale. `drift-check`: manifest 46 ⊇ spec CRUD 46; MCP covers 263 + excludes 37 of 300 operations. **A wrong deletion condition of mine was caught:** the MCP `SERVER_DERIVED_FIELDS` guard was marked "delete once re-pinned" — removing it showed the generated schemas are NON-STRICT, so `trustScore` is silently STRIPPED rather than refused, which would let an agent believe it recorded a score it did not. Guard restored; its real deletion condition is "once those schemas become `.strict()`". Prettier/eslint clean, 396/397 SDK tests. **ONE red by design:** the freshness tripwire requires `sourceRef` to name a real problem-studio release tag, and 9.1.0 is neither committed nor tagged — see below. |
| 2026-08-15 | s7-s8-tdd | S7, S8 | `done` — v9.1.0 (additive). **PLAN COMPLETE.** | *(uncommitted at time of writing)* | Strict TDD: 17 failing tests first; the three "a lease blocks nothing" tests passed from the start by construction and now guard the invariant. Six registry-drift guards fired on the new error class and events (remediation triple, factory-name map, event catalog, OpenAPI code enum, frame-vocabulary §12, RLS table list) — each registered rather than suppressed. **Coverage gate caught a real gap** (branches fell to 89.72): fixed by unit-testing the exported extractor and by extracting the duplicated `String(date)` coercion into `src/domain/time.ts` — the ADR-0022 millisecond bug had been copy-pasted into four modules. **Corrected an earlier wrong diagnosis** (see Surfaced, below): the RLS failure was three unseeded tables, not a restrictive policy; the real-Postgres suite now passes in full for the first time. **MCP exposure deliberately withheld** — its own drift guard forbids advertising operations absent from the pinned 7.4.1 spec, and the tenant surface is capped at 20 tools (QA-1); both are right, so the capability ships on the SDK facade and waits for the re-pin. Final gate: 1420 tests / 210 files, coverage 98.18 / **90.06** / 98.85 / 98.18, doc-drift + skill-drift + db-generate clean, lint unchanged from baseline. |
| 2026-08-15 | s5-s6-tdd | S5, S6 | `done` — v9.0.0 (**breaking**), S6 partial | *(uncommitted at time of writing)* | Strict TDD: 14 failing tests first. D1 resolved to a watermark. Two bugs my own tests caught mid-implementation: `String(dateObject)` drops milliseconds (silently collapsed the watermark comparison to whole seconds), and the sweep needed its watermark offset one ms past the newest change it revalidated. Blast radius was ONE test — `piiRegistry`'s allowlist guard correctly flagged the five removed fields as stale entries. **S6's stop condition fired as designed:** `trustScore` was not invented; it is removed from the write surface and reported null pending operator decision D5. MCP gained a local guard so the pinned-schema skew cannot leak a known-refused field past its "validated before any API call" promise. Final gate: 1362 tests / 204 files, coverage 98.13 / **90.05** / 98.82 / 98.13 (branches within 0.05 of the floor), doc-drift + skill-drift + db-generate clean, lint unchanged from baseline. Also corrected stale pre-S4 text still in the skill guide (`frameSessionId` described as "optional, transient — never stored"). |
| 2026-08-14 | s3-s4-tdd | S3, S4 | `done` — v8.0.0 (**breaking**) | *(uncommitted at time of writing)* | Strict TDD: the S3 race was REPRODUCED against real Postgres (`[201, 201]`, cycle committed) before any fix. Chose a per-problem `FOR UPDATE` lock over SERIALIZABLE (see S3) and dropped the `NOT NULL` tightening (see S4) — both departures argued in [ADR-0021](../adr/0021-gate-serialization-and-mandatory-session.md). Blast radius: **27 tests failed** on the first full run; 3 encoded the superseded contract and were INVERTED with rationale in-file (`use-forces-disposition`, `premise-gate-completeness` E1/E2, `crud/registration`), the rest were fixtures updated via a new `test/_helpers/premiseSession.ts`. Final gate: 1334 tests / 201 files, coverage 98.12 / **90.1** / 98.81 / 98.12 (branches within 0.1 of the floor), doc-drift + skill-drift clean, build clean, lint unchanged from baseline. **Pre-existing failure found, not caused here and not fixed:** `tenant-rls.postgres.test.ts` fails identically at HEAD — `session_assessments` rows are invisible to their own tenant under RLS. |
| 2026-08-14 | s1-s2-tdd | S1, S2 | `done` — v7.5.0 | *(uncommitted at time of writing)* | Strict TDD: 12 failing tests written first, then the minimum wiring. Full gate green — 1318 tests / 198 files, coverage 98.13 / **90.12** / 98.81 / 98.13, doc-drift clean, build clean, lint unchanged from HEAD baseline (3 pre-existing errors, none in touched files). `concurrency.ts` 0 → 100 % covered. **One regression found and fixed:** `test/unit/generated-handlers.test.ts` had a fake `reply` with no `.header()`; the double was completed rather than making production code defensive against a fake. **One plan error corrected** — a body-supplied `version` was already refused by `.strict()`, not silently discarded (see S1). SDK + MCP shipped alongside: `ifMatch` on `update`/`delete`, `VersionConflictError` / `PreconditionFailedError`, no auto-retry of a stale precondition; changeset `conditional-writes-if-match`. |

**Status vocabulary:** `not-started` · `in-progress` · `blocked` · `done` · `regressed`

### Step status board

| Step | Size | Depends on | Status |
|---|---|---|---|
| S1 OCC in CRUD factory | M | — | **`done`** (v7.5.0) |
| S2 Retrofit If-Match handler | XS | S1 | **`done`** (v7.5.0) |
| S3 Gate mutual exclusion | M | S1 | **`done`** (v8.0.0) |
| S4 Mandatory session on writes | M | S3 | **`done`** (v8.0.0) |
| S5 Per-session dirty | M | S4 | **`done`** (v9.0.0) |
| S6 Derived trust counters | S | — | **`done`** except `trustScore` (blocked on D5) |
| S7 Claim leases | L | S1, S3, S4 | **`done`** (v9.1.0) |
| S8 Agent event feed | M | S5 | **`done`** (v9.1.0) |

S6 is independent and can run in parallel with S1–S2.

---

## Surfaced during execution (not scheduled)

- **The other half of the threat model.** Everything in this plan defends the
  ledger against *another agent*. It defends nothing against *another process
  with a connection string* — all thirteen gates live in the HTTP write path,
  and a direct SQL write produces states no gate would allow with nothing
  detecting it. Planned separately in
  [ledger-integrity-plan.md](./ledger-integrity-plan.md), because it is a
  trust-boundary problem rather than a concurrency one.

- **D4 — gate ordering.** See the decision table. A terminal refusal arriving
  second is a real cost to agent round trips.
- ~~**RLS defect, pre-existing.**~~ **RESOLVED in S7 — and the earlier diagnosis
  was WRONG.** It was not "a policy too restrictive to let a tenant read its own
  rows". Three tenant-owned tables — `session_assessments`,
  `justification_sets`, and `leases` as added — were **listed in the RLS proof
  but never seeded**, so the suite asserted against rows that did not exist and
  failed on the first, leaving every table after it unexercised. The policies
  were correct; the proof was missing. The corrected finding is "isolation was
  UNPROVEN for three tables", not "broken for one" — a different severity and a
  different remedy (seeds, not a policy rewrite). The suite now passes in full.

## The one thing the operator must do

**Tag the release, then re-pin.** The SDK is synced to 9.1.0 in *content* — every
generated type, schema and acceptance assertion matches the live spec — but its
*provenance* is not legitimate yet. `spec.meta.json.sourceRef` reads
`uncommitted-working-tree`, because that is literally where the spec came from:
nothing in this repository is committed, so there is no `v9.1.0` tag to name.

`tools/spec-sync/freshness.test.ts` fails on exactly that, and it is right to.
Its message says "lags server release v7.4.1", which reads oddly — the pin is
*ahead* of every tag, not behind — but the assertion it makes ("the pin must name
a real release tag") is true and unmet.

```bash
# in problem-studio, once the work is committed
git tag v9.1.0

# in frame-sdk
node tools/spec-sync/sync.ts --origin=<server>/openapi.json --source-ref=v9.1.0
pnpm gen && pnpm verify
```

Until then the SDK is usable and correct, and one guard is honestly red.

## Session start checklist

For any agent picking this up cold:

1. Read the **Execution ledger** — the banner at the top may be stale; the table is not.
2. `git log --oneline -5` and compare with the last ledger row's commit.
3. Re-verify the finding for the step you are taking. Every claim in this document
   carries a `file:line`; if it no longer matches, the plan is wrong and the code
   is right — fix the plan first, in its own commit.
4. Take exactly one step. Append a ledger row before you finish, whatever the outcome.

---

## Related

- Machine-readable plan (PlanSchema v0.3.0): `.repo/storage/01KM18ZD23GC3TDVN7W0GX2000/multi-agent-readiness-plan.json`

  It validated clean at authoring time (0 schema errors, 0 well-formedness
  errors; the only warnings are constraint-debt notices, correct for an
  unexecuted plan). Re-validate after any edit — keep `validationBudget.valDone`
  in step with the ledger:

  ```bash
  npx tsx -e "const M=await import('./.repo/schemas/01KM18ZD23GC3TDVN7W0GX2000-plan-schema.ts');\
  const p=JSON.parse(require('fs').readFileSync('.repo/storage/01KM18ZD23GC3TDVN7W0GX2000/multi-agent-readiness-plan.json','utf8'));\
  const r=M.PlanSchema.safeParse(p); if(!r.success){console.error(r.error.issues);process.exit(1)}\
  console.log(M.validateWellFormedness(r.data))"
  ```

- [`PURPOSE.md`](../../PURPOSE.md) — "derived, not asserted"; PALS's Law
- [`FRAME-VISION.md`](../../FRAME-VISION.md) — clean-slate session start; "use forces disposition"
- [ADR-0013](../adr/0013-attention-and-scale.md) — bounded review / "use forces disposition" (S4 and S5 both act on it)
- [ADR-0012](../adr/0012-justification-sets.md) — justification sets (S3 makes its acyclicity check race-free)
- [`README.md`](../../README.md) — repository overview
