---
title: "ADR-0023: Advisory Work Leases and the Session Feed (v9.1.0)"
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

# ADR-0023: Advisory Work Leases and the Session Feed (v9.1.0)

| | |
|---|---|
| **Status** | Accepted — additive |
| **Date** | 2026-08-15 |
| **Scope** | New `leases` table + 4 routes; `GET /frame-sessions/{id}/feed`; one new error class |
| **Plan** | [multi-agent-readiness-plan.md](../history/multi-agent-readiness-plan.md) steps S7–S8 (the last two) |
| **Builds on** | [ADR-0020](./0020-optimistic-concurrency-contract.md), [ADR-0021](./0021-gate-serialization-and-mandatory-session.md), [ADR-0022](./0022-per-session-revalidation-and-derived-trust.md) |

## 1. Two gaps

**S7 — nothing says "I am working on this."** `resumptions` records *sequential*
handoff: here is where I stopped. It says nothing about two agents working the
same claim at the same time, which is exactly the duplicate effort this system
exists to eliminate. An agent about to spend an hour on a SAT search had no way
to announce it and no way to discover someone else already had.

**S8 — an agent could not learn its dispositions went stale.** The outbox pushes
to external URLs. Nothing let an agent ask "what happened to the claims I
accepted?", so a session either re-read the whole slate on a timer or kept
working from dispositions that had quietly stopped being true — the
continuity-of-assumption `FRAME-VISION.md` exists to prevent, arriving by a
different road.

## 2. S7 — the decision, and the rule that shapes it

**A lease is a coordination signal. It is never an authorization boundary.**

No write path consults a lease. A leased claim stays writable by anyone,
including a session that holds no lease at all. What a lease refuses is the
duplicate *claim of work*, never the work.

That is not a simplification; it is the load-bearing decision. If a lease could
block a write, a dead agent's forgotten lease would strand a claim until a human
intervened — and the slide from "advisory" to "permission" is gradual, with each
individual step looking reasonable ("just refuse the write if someone is clearly
mid-search…"). Expiry exists precisely so nothing ever needs rescuing;
consultation would reintroduce what expiry was designed to prevent.

Because that invariant is **negative**, it rots silently: nothing fails on the
day someone adds the first consultation. So it is pinned mechanically —
`test/architecture/leases-are-advisory.test.ts` fails the build if any module
other than `frame/leases.ts` reads or writes the table, and asserts explicitly
that `crud/factory.ts` contains no mention of leases. The guard's patterns were
checked against a simulated consultation to confirm they actually catch one.

### Shape

| Choice | Why |
|---|---|
| Held by a **session**, not an agent | An agent may run several sessions; it is the session that is doing the work. |
| **One row per subject**, reused on takeover | A subject keeps a stable lease id, and the holder re-acquiring is idempotent rather than a second row. |
| Expiry evaluated **on read** | No reaper to fail, and no lease that outlives the process holding it. |
| TTL default 900s, ceiling 21600s | A lease long enough to be forgotten is a lock. |
| Refusal names **holder and expiry** | `409 lease_held` (`ER:LSE`), `retryable: true`, remediation `wait_retry` with `retryAfter` = seconds until it frees. A conflict that does not say who holds it leaves an agent with no move but blind retry. |

`lease_held` reuses the existing `wait_retry` remediation. No new vocabulary
entry: the action really is "wait, then retry", and adding a verb for that would
have made every consumer learn a synonym.

## 3. S8 — the decision

`GET /frame-sessions/{id}/feed` — a **pull** feed over the **existing** outbox,
scoped to the claims this session has disposed.

- **One event spine.** A second would drift, and the divergence would be
  invisible until an event appeared in one and not the other.
- **Scoped to dispositions.** The value is a short list an agent can act on; an
  unfiltered firehose is the slate re-read it replaces. A session that has
  disposed nothing watches nothing and gets an empty feed — reported as
  `watchedClaims: 0` so the emptiness is legible rather than suspicious.
- **A keyset cursor on `(occurredAt, id)`.** Two events can share a millisecond;
  a timestamp-only cursor would silently drop the second. Polling an empty page
  does **not** advance the cursor, so an idle poll cannot skip an event that
  arrives in the same instant.
- **An unknown cursor is refused (422).** Treating it as "from the beginning"
  replays everything; treating it as "from now" skips everything. Both are worse
  than saying so.

The extractor that maps an event to the claims it touches is the piece most
likely to be silently wrong in both directions, so it is exported and unit-tested
per arm. The subtlety worth naming: `payload.id` is a claim id **only** on
`Claim*` events — on `EvidenceCreated` it is the evidence's own id, and reading
it as a claim would scope the feed to rows that match no disposition and hide the
event entirely.

Lease events feed back in: a `LeaseAcquired` on a claim you are watching is
exactly "somebody just started work on your premise".

## 4. What this found on the way

Adding `leases` to the real-Postgres RLS proof surfaced that **three tenant-owned
tables were listed in that proof but never seeded** — `session_assessments`,
`justification_sets`, and (as written) `leases`. The suite asserted against rows
that did not exist and failed on the first of them, so every table after it was
never exercised.

An earlier session characterised that failure as "a policy too restrictive to
let a tenant see its own rows". **That was wrong**: the policies were fine, the
proof was missing. The correction matters because it changes the remedy — seeds,
not a policy rewrite — and because "isolation was unproven for three tables" is a
different finding from "isolation was broken for one".

The RLS suite now passes in full, and `leases` carries the same isolation
contract as every other problem-scoped table (migration `0047_leases_rls.sql`).
Being "only coordination data" is not a reason to leak which tenant is working on
what.

## 5. Consequences

**Positive**

- Two agents can see each other's work in flight, and the refusal tells them who and until when.
- A session can refresh from a short, scoped list instead of re-reading a slate.
- Three tables' tenant isolation is now actually proved.

**Negative / accepted**

- A lease guarantees nothing. An agent that ignores leases is not stopped — by
  design, and stated plainly in the API description so nobody plans around a
  guarantee that is not there.
- The feed is polled, not pushed. An agent that never polls learns nothing; the
  premise gate remains the safety property.
- The feed reads the outbox, whose retention is the outbox's. Events pruned
  there vanish from feeds.

## 6. The plan is complete

S1–S8 of [multi-agent-readiness-plan.md](../history/multi-agent-readiness-plan.md) have
shipped. One sub-item remains deliberately unbuilt: `trustScore` awaits the
operator's weighting policy (ADR-0022 §3, decision D5). Two decisions stay open —
D4 (gate ordering) and D5 — and neither blocks the concurrency work.
