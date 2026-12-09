---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5.2 and Claude Opus 5.5 via Claude Code"
  date: "2026-12-09"
---

# Working the same map at the same time

Part of the [frame-problem-solving skill](../SKILL.md). Read this whenever
another agent, session or person may be writing to the same problem. The
guide for people is [docs/guides/multi-agent.md](../../../../docs/guides/multi-agent.md).

Four mechanisms, each guarding something different:

| Mechanism | Guards | Enforced? |
|---|---|---|
| `If-Match` on a row | one row against a lost update | yes, when you send it |
| The problem lock | graph invariants (acyclicity, premise gates) across concurrent writes | always |
| Your session's disposition | which claims *you* may lean on | always |
| Leases | not duplicating someone's expensive job | **no — advisory** |

```text
the gates are the safety property
coordination is courtesy
```

## Writing safely: the row's `version` is its `ETag`

Every read and every successful write returns `ETag: "<version>"`. Echo it in
`If-Match` and your write applies only while the row is still where you left it.

```http
GET /claims/{id}

PATCH /claims/{id}
If-Match: "7"
{ "qualityStatus": "VRF", "changedByAgentId": "<agentId>" }
```

```text
GET   /claims/{id}                → 200, ETag: "7"
PATCH /claims/{id}  If-Match: "7" → 200, ETag: "8"   (applied)
PATCH /claims/{id}  If-Match: "7" → 409 ER:VER       (someone else got there)
```

Omitting `If-Match` writes unconditionally. For a lone operator that is
harmless. **If another agent may touch the same row, omitting it is the
difference between a refusal and a silent loss** — the lost write still returns
`200`, still increments `version`, and leaves an audit trail that looks intact.

Handle `ER:VER` by re-reading and re-applying your change to what is there now,
never by resending the same body.

**It guards one row, not an invariant.** A gated write locks its problem before
reading, so two concurrent writes cannot jointly close a cycle neither closes
alone. The loser waits and is then refused on the merits
(`justification-acyclic`), not aborted. Writes to different problems still run
concurrently.

## Your review queue is yours

`reviewQueue` on the slate is **critical ∪ quarantined ∪
changed-since-this-session-last-revalidated**. A sweep that names your session
advances only your watermark:

```http
POST /problems/{id}/sweep
{ "frameSessionId": "<sessionId>" }
```

Another agent's sweep does not empty your queue. A sweep with no
`frameSessionId` counts as nobody's review — if you sweep as part of a session,
say so. And never treat "not in my queue" as "reviewed": claims changed before
your session opened load `unreviewed`, and only the premise gate stops you
leaning on them.

## Not duplicating another agent's work

**Before an expensive job, take a lease. It stops nobody — that is the point.**

```http
POST /leases
{ "problemId": "<problemId>", "subjectType": "claim", "subjectId": "<claimId>",
  "frameSessionId": "<sessionId>", "ttlSeconds": 2400,
  "note": "running the order-7 search; about 40 minutes" }

POST /leases/{id}/renew

POST /leases/{id}/release

GET /problems/{id}/leases
```

`201` means you have announced it. `409 ER:LSE` (`lease-held`) means someone else
has: the envelope names the holder and `retryAfter`, the seconds until it frees.
Wait, work elsewhere, or proceed — the claim stays writable by anyone, including
you after a 409.

Expired leases are freely reclaimable, so a dead agent can never strand a
subject. Re-acquiring your own lease is idempotent; renewing an expired one is
refused — acquire again. Release is holder-only. Never plan around a lease
keeping someone out: it will not, and the day it did, a forgotten lease would
freeze the ledger.

## Learning that your premises moved

Poll your feed instead of re-reading the slate.

```http
GET /frame-sessions/{id}/feed?limit=50
```

```text
{ frameSessionId, watchedClaims, cursor, hasMore,
  events: [{ id, eventName, occurredAt, claimIds }] }
```

It returns only events touching claims **you disposed** — evidence,
verifications, justification sets, edges, conflicts, sweep demotions, and
`LeaseAcquired` on a claim you watch. `watchedClaims: 0` means you have disposed
nothing, so an empty feed is correct, not broken.

Pass the returned `cursor` back as `after` to page forward. An empty page does
not advance the cursor, so idling cannot skip an event. An unknown cursor is a
422 — never guess one.

When an event names a claim you accepted, **re-review it before leaning on it
again**: your disposition is now older than the claim. Re-reviewing is a `PATCH`
of your existing assessment, not a new one.

## An agent's record is derived

`totalAssertions` · `confirmedAssertions` (`VRF`/`DRV`) · `refutedAssertions`
(`RFT`) · `disputedAssertions` (quarantined) are **computed from the claims** and
refused on write. They are states, not totals — resolving a conflict lowers
`disputedAssertions`.

`trustScore` is **always null**. A score needs a weighting policy, which is an
operator decision; inventing one would be an asserted value dressed as a derived
one. Do not report it as a number, and do not compute your own and present it as
the ledger's.

## Merging maps

`POST /problems/{id}/merge` with `{ "fromProblemId": … }` folds another
problem's record into this one by content, not by name. Merged claims arrive
`unreviewed`: a merge grants provenance, never acceptance. Expect contradictions
at merge — two honest maps of the same territory is where they surface.
