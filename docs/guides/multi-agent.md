---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5.5 via Claude Code — coalesced from five guides written by Claude Opus 5 (1M context) via Claude Code, 2026-08-14/15"
  date: "2026-12-09"
---

# Many agents, one ledger

This work is subject to the methodological caveats and commitments described in
[@DISCLAIMER.md](../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable
> reference should be taken for granted.

↑ [Documentation index](../README.md) · [Root README](../../README.md)

This guide is for any client, human or agent, writing to a ledger that someone
else may be writing to at the same time. Every mechanism below exists because two
writers could otherwise lose work, break an invariant together, or build on
something neither reviewed. The decisions behind them are ADRs
[0020](../adr/0020-optimistic-concurrency-contract.md)–[0023](../adr/0023-advisory-leases-and-session-feed.md);
the plan that sequenced them is
[multi-agent-readiness-plan.md](../history/multi-agent-readiness-plan.md).

## How the mechanisms fit together

| Concern | Mechanism | Since |
|---|---|---|
| Two writers, one row | [`If-Match` / `ETag`](#conditional-writes-if-match--etag) | 7.5.0 |
| Two writers, one problem's invariant | the problem lock ([ADR-0021](../adr/0021-gate-serialization-and-mandatory-session.md)) | 8.0.0 |
| Leaning on something unreviewed | [the premise gate](#premise-bearing-writes-the-acting-session) | 8.0.0 |
| What *I* must re-review | [the session watermark](#what-a-session-must-review) | 9.0.0 |
| An agent's track record | [derived counters](#an-agents-record-is-derived-not-declared) | 9.0.0 |
| Not duplicating work | [leases](#leases-and-the-session-feed) | 9.1.0 |
| Learning my premises moved | [the session feed](#the-feed-finding-out-what-changed) | 9.1.0 |

The first four are **enforced**. Leases and the feed are **coordination**: they
make other agents visible, and they do not make anything safe on their own — the
gates do that.

All error handling follows the one agent contract (ADR-0015): **branch on
`code`, dispatch on `remediation.action`, retry iff `retryable`.**

---

## Conditional writes (`If-Match` / `ETag`)

**The row's `version` is its entity tag.** Read it, echo it, and your write
applies only while the row is still where you left it.
Decision record: [ADR-0020](../adr/0020-optimistic-concurrency-contract.md).

### The contract in one table

| You send | You get | What to do |
|---|---|---|
| no `If-Match` | the write applies unconditionally | Nothing. This is legitimate — and it is what you should **not** do when another agent may be writing the same row. |
| `If-Match: "3"` and the row is at 3 | `200` + `ETag: "4"` | Keep the new ETag for your next write. |
| `If-Match: "3"` and the row has moved | `409` `version_conflict`, `retryable: true` | Re-read, re-apply your change to the fresh row, retry. |
| `If-Match: garbage` | `412` `precondition_failed`, `retryable: false` | Fix your client. Never retried automatically. |
| `If-Match` on a row with no `version` | `412` | Retry without the header. Only `/claim-audit-log` is affected. |

All three ETag spellings are accepted: `"3"`, `W/"3"`, and a bare `3`.

### Where it applies

- **Every** `PATCH /<resource>/{id}` and `DELETE /<resource>/{id}` on the CRUD
  surface, for all 45 entities that carry a `version` column.
- `POST /questions/{id}/resolve`.
- `ETag` is returned on `GET /<resource>/{id}`, `POST /<resource>`, and every
  successful conditional write.

`ClaimAuditLog` has no `version` column, so `/claim-audit-log` participates in
none of this — and its OpenAPI declares no `If-Match`, so you will not be
offered a parameter that can only fail.

### Read → modify → write

```bash
# 1. Read, and keep the ETag.
curl -si http://localhost:8086/claims/$ID -H "Authorization: Bearer $TOKEN" \
  | tee /tmp/read.txt | grep -i '^etag:'
# etag: "7"

# 2. Write conditionally.
curl -si -X PATCH http://localhost:8086/claims/$ID \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'If-Match: "7"' \
  -d '{"confidenceLevel":"moderate","changedByAgentId":"'$AGENT'","changeReason":"reviewed"}'
# HTTP/1.1 200 OK
# etag: "8"
```

If another agent got there first:

```json
{
  "type": "/errors/version_conflict",
  "title": "version_conflict",
  "status": 409,
  "code": "ER:VER",
  "retryable": true,
  "remediation": { "action": "reread_retry" }
}
```

### Retrying correctly

A `409` here carries `reread_retry`, and that is meant literally — re-read the
row, re-apply your change on top of what is now there, and send the *new* ETag.

```ts
async function conditionalPatch(url: string, body: unknown, attempts = 3) {
  for (let i = 0; i < attempts; i++) {
    const current = await fetch(url, { headers: auth });
    const etag = current.headers.get("etag")!;

    const res = await fetch(url, {
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json", "If-Match": etag },
      body: JSON.stringify(body),
    });

    if (res.status !== 409) return res;   // 200, or a refusal worth surfacing
    // 409: someone else won. Loop re-reads and re-applies.
  }
  throw new Error(`still conflicting after ${attempts} attempts`);
}
```

Do **not** retry a `412`. It means the header itself was malformed — retrying
sends the same malformed header.

### What a row guard does not protect

`If-Match` guards **one row**. Two agents can each add a justification set that
is acyclic on its own and jointly forms a cycle: the two writes touch different
rows, so neither ETag is stale. **As of v8.0.0 that race is closed by a different
mechanism** — a gated write takes a lock on its *problem* before reading the
graph, so the second writer waits, then sees the truth and is refused on the
merits ([ADR-0021](../adr/0021-gate-serialization-and-mandatory-session.md)). The
two compose and neither replaces the other. A `200` here proves your row was not
clobbered; it proves nothing about invariants beyond that row.

For a single operator, omitting `If-Match` is harmless. For **N agents on one
ledger it is the difference between a refusal and a silent loss** — the write
still returns `200`, the version still increments, and the audit trail still
looks intact. Send the header.

---

## Premise-bearing writes: the acting session

**If your write leans on a claim, it must say which session is doing the
leaning — and that session must have reviewed the claim first.**
Decision record: [ADR-0021](../adr/0021-gate-serialization-and-mandatory-session.md).
Breaking as of **v8.0.0**.

### Which writes are premise-bearing

| Write | Session required? |
|---|---|
| `POST` / `PATCH /justification-sets` | **yes** — always |
| `POST` / `PATCH /claim-relationships` with `type: depends_on` | **yes** |
| `POST` / `PATCH /claim-relationships` with `contradicts`, `implies`, `supports` | no — and no session is stored |
| `POST /claims`, `/evidence`, `/verifications` | no |

`depends_on` is included because [ADR-0012](../adr/0012-justification-sets.md)
derives an implicit justification set from exactly those edges — it is the same
epistemic act through a different endpoint
([ADR-0017](../adr/0017-premise-gate-completeness.md)).

`contradicts` is excluded on purpose: recording a contradiction is how a
quarantine gets *resolved*, so gating it would make quarantine inescapable.

### The three-step flow

```bash
# 1. Open a session (once per working session, not per write).
SESSION=$(curl -s -X POST $API/frame-sessions -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"problemId":"'$P'","agentId":"'$AGENT'","formalizationLevel":"FL-2",
       "startedAt":"2026-08-14T00:00:00Z"}' | jq -r .id)

# 2. Review each premise — this is the disposition, not a formality.
curl -s -X POST $API/session-assessments -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"frameSessionId":"'$SESSION'","claimId":"'$PREMISE'","disposition":"accepted"}'

# 3. Now you may lean on it.
curl -s -X POST $API/justification-sets -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"problemId":"'$P'","claimId":"'$GOAL'","members":["'$PREMISE'"],
       "frameSessionId":"'$SESSION'"}'
```

Step 2 is the point of the whole mechanism. `accepted` means *this session has
looked at the claim and accepts its evidence and proof path without reopening
it* — not "it was true last time." A claim may be `proved` and still be
`unreviewed` in your session. Inheriting the record is not inheriting belief
([ADR-0013](../adr/0013-attention-and-scale.md), "use forces disposition").

### The two refusals, and what each means

Both carry `law: VISION:methodic-doubt` and `remediation.action: dispose_claim`.
They differ in whether a session was named at all.

**No session declared** — `violations[].rule: "session-required"`:

```json
{
  "status": 422,
  "law": "VISION:methodic-doubt",
  "violations": [{ "path": "/frameSessionId", "rule": "session-required" }],
  "remediation": { "action": "dispose_claim", "claimIds": ["c1"], "disposition": "accepted" }
}
```

Note there is **no `frameSessionId` in the remediation** — that absence is the
instruction. Declare a session of your own, dispose the named claims in it, retry.

**Session declared, premise not accepted** — `violations[].rule: "use-forces-disposition"`:

```json
{
  "remediation": {
    "action": "dispose_claim",
    "claimIds": ["c1"],
    "frameSessionId": "fs-7",
    "disposition": "accepted"
  }
}
```

Here the remediation names the session. Post the disposition and replay the
identical write. An agent already branching on `dispose_claim` handles both — it
only has to notice whether `frameSessionId` came back.

### What gets recorded

`frameSessionId` is stored on the row, so the ledger can answer *which session
leaned on this claim*:

```bash
curl -s $API/justification-sets/$ID -H "$AUTH" | jq .frameSessionId
# "fs-7"
```

It is null on rows written before v8.0.0, and on `contradicts` edges — a session
there would imply a review that never happened.

### Migration from ≤ 7.5.0

**No data migration.** The column is additive and nullable; nothing is
backfilled. A `NOT NULL` was deliberately **not** applied: it would require
inventing a session for historical rows, which is exactly the fabricated
provenance this system exists to prevent.

What you must change is **client code on two write paths**. If you are a single
operator writing sequentially, the cheapest correct adaptation is to open one
session per working session and dispose premises as you go — which is the
workflow the model always intended.

### Ordering cost

Gated writes take a lock on the **problem** before reading, so two agents cannot
both pass a gate that they jointly violate; writes to *different* problems are
unaffected. One cost: a session-less write that would *also* close a cycle
reports `session-required` first and the cycle only on the retry — two round
trips. See [ADR-0021 §4](../adr/0021-gate-serialization-and-mandatory-session.md).

---

## What a session must review

**Your review queue is yours.** Another agent sweeping the same problem no
longer empties it.
Decision record: [ADR-0022](../adr/0022-per-session-revalidation-and-derived-trust.md).
Behaviour change as of **v9.0.0**.

### The queue

`GET /frame-sessions/{id}/slate` returns `reviewQueue` — the claims **this
session** must look at (ADR-0013 bounded review):

```
critical  ∪  quarantined  ∪  dirty-for-me
```

- **critical** and **quarantined** are properties of the claim. Everyone sees them.
- **dirty-for-me** is `dirtiedAt >= my session's revalidatedAt`.

Everything else loads `unreviewed` and is gated on use instead — you may inherit
the record without reviewing all of it, but you may not *lean* on any part
without reviewing that part.

### The watermark

| Field | Where | Meaning |
|---|---|---|
| `claims.dirtiedAt` | claim | when it last changed. Monotonic — a sweep no longer clears it. |
| `claims.dirty` | claim | problem-level "unsettled since the last sweep". Unchanged. |
| `frame_sessions.revalidatedAt` | session | **your** watermark. Only your own sweep moves it. |

```bash
# Sweep AS a session to advance your watermark.
curl -s -X POST $API/problems/$P/sweep -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"frameSessionId":"'$SESSION'"}'

curl -s $API/frame-sessions/$SESSION -H "$AUTH" | jq .revalidatedAt
# "2026-08-15T00:31:07.211Z"
```

A sweep **without** `frameSessionId` still settles the problem-level `dirty`
flag, but advances nobody's watermark — so it does not count as anyone's review.
If you are sweeping as part of a session, say so.

### What changed, concretely

Before v9.0.0, this happened and nothing reported it:

```text
A and B both open sessions on problem P
claim C changes           → in A's queue, in B's queue
A sweeps                  → C leaves A's queue …and B's
B never reviewed C, and nothing told B it had vanished
```

Now:

```text
A sweeps  → C leaves A's queue.  B's queue still has C.
B sweeps  → C leaves B's queue too.
C changes again → C returns to both queues.
```

### The bound worth knowing

**A session's queue is the changes since it opened.** A claim changed *before*
your session started is not in your queue.

That is deliberate, and it is safe: those claims are still `unreviewed` for you,
and [the premise gate](#premise-bearing-writes-the-acting-session) refuses any
write that leans on them. The queue tells you what to look at first; the gate is
what actually stops you building on something you never checked.

If you want a session to consider older changes, open it with an earlier
`startedAt`, or sweep once to establish a watermark and work forward from there.

Sessions that existed before v9.0.0 have no watermark and fall back to
`startedAt`, so a long-running session's first slate may list **more** claims
than it did before. That is the correct direction — over-report, never
under-report — and it settles on that session's first sweep.

---

## An agent's record is derived, not declared

**You cannot type an agent's track record. It follows from the claims.**
Decision record: [ADR-0022](../adr/0022-per-session-revalidation-and-derived-trust.md).
Breaking as of **v9.0.0**.

### What you get

`GET /agents/{id}` and `GET /agents` both return, derived on read:

| Field | Counts the agent's claims that are… |
|---|---|
| `totalAssertions` | authored by it, in any problem |
| `confirmedAssertions` | in `VRF` or `DRV` — the evidence-backed positive states |
| `refutedAssertions` | in `RFT` |
| `disputedAssertions` | `quarantined` by an unresolved contradiction |

These are **states, not running totals**. They move both ways: resolve a
contradiction and `disputedAssertions` falls; refute a verified claim and it
leaves `confirmedAssertions` for `refutedAssertions`.

```bash
curl -s $API/agents/$AGENT -H "$AUTH" | jq '{totalAssertions, confirmedAssertions, refutedAssertions, disputedAssertions}'
# { "totalAssertions": 12, "confirmedAssertions": 5, "refutedAssertions": 1, "disputedAssertions": 0 }
```

The state sets are the ones the laws already use — `VRF`/`DRV` is exactly the
pair the Verification Law gates, quarantine is ADR-0014's mark. Nothing here
invents a category.

### What you cannot do

```bash
curl -s -X POST $API/agents -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"name":"me","type":"ai_model","trustScore":0.99}'
# 422 validation_failed
```

`trustScore`, `totalAssertions`, `confirmedAssertions`, `refutedAssertions` and
`disputedAssertions` are refused on `POST` **and** `PATCH`. Before v9.0.0 they
were writable and **nothing computed them** — a number you could set to anything,
that no code ever checked or updated.

### `trustScore` is null, on purpose

It is reported absent, not fabricated.

A *count* is a computation. A *score* is a policy: it requires deciding how much
a refutation weighs against a confirmation, whether a dispute counts against an
agent before it resolves, whether recent work counts for more. Those are
judgements about epistemics, not arithmetic over rows.

Inventing a weighting here would have re-created the exact defect this change
removes — an asserted number wearing the costume of a derived one
([PURPOSE.md](../../PURPOSE.md): derived, not asserted). So the field is `null`
and says why. **To make it real**, decide the weighting policy; the inputs are
already correct and complete, and only the choice is missing.

### Migration from ≤ 8.0.0

- **No data migration.** The columns still exist; the values are computed on read.
- **Client change:** stop sending those five fields on agent writes. Any client
  that was setting them was writing something nothing consumed.
- **Reading:** the counters now reflect reality rather than whatever was last
  typed. If your dashboard showed a curated `trustScore`, it will now show null.

---

## Leases and the session feed

Two things you can do as of **v9.1.0**: say what you are working on, and find out
what changed under you.
Decision record: [ADR-0023](../adr/0023-advisory-leases-and-session-feed.md).

### Leases: saying what you are working on

**A lease is advisory. It stops nobody.** It exists so two agents do not each
spend an hour on the same SAT search — not to protect a claim.

```bash
# "I am working on this claim for the next 40 minutes."
curl -s -X POST $API/leases -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"problemId":"'$P'","subjectType":"claim","subjectId":"'$C'",
       "frameSessionId":"'$SESSION'","ttlSeconds":2400,
       "note":"running heesch-sat to level 7"}'
# 201 { "id": "…", "expiresAt": "2026-08-15T01:11:07.000Z", … }
```

Someone else already on it:

```json
{
  "status": 409,
  "code": "ER:LSE",
  "retryable": true,
  "detail": "claim 'c-42' is leased by session 'fs-7' until 2026-08-15T01:11:07Z — leases are advisory, so you may still write to it; this refuses only the duplicate claim of work",
  "violations": [{ "path": "/subjectId", "rule": "lease-held", "expected": "held by frameSessionId 'fs-7' until …" }],
  "remediation": { "action": "wait_retry", "retryAfter": 1840 }
}
```

You now have a real choice: wait `retryAfter` seconds, work on something else, or
go ahead anyway — **the claim is still writable.** That last option is not a
loophole; it is the design.

| Verb | Call |
|---|---|
| Acquire / extend | `POST /leases` |
| Renew | `POST /leases/{id}/renew` — holder only, and only while live |
| Release early | `POST /leases/{id}/release` — holder only |
| See who holds what | `GET /problems/{id}/leases` — live leases only |

Notes on the edges:

- **Re-acquiring your own lease is idempotent** and returns the same lease id.
- **An expired lease is freely reclaimable by anyone**, with no operator action.
  Expiry is evaluated on read, so a dead agent cannot strand a subject.
- **Renewing an expired lease is refused.** Re-acquire instead — renewing would
  assert a hold you no longer have.
- **TTL ceiling is 6 hours** (default 15 minutes). A lease long enough to be
  forgotten is a lock.

**What a lease is not:** a permission. No write path consults it, and
`test/architecture/leases-are-advisory.test.ts` fails the build if that ever
changes. Do not design a workflow that depends on a lease keeping someone out —
it will not, and the day it did, a forgotten lease would strand the ledger.

### The feed: finding out what changed

```bash
curl -s "$API/frame-sessions/$SESSION/feed" -H "$AUTH"
```

```json
{
  "frameSessionId": "fs-7",
  "watchedClaims": 12,
  "cursor": "evt-91",
  "hasMore": false,
  "events": [
    { "id": "evt-90", "eventName": "EvidenceCreated",
      "occurredAt": "2026-08-15T00:58:11.204Z", "claimIds": ["c-42"] },
    { "id": "evt-91", "eventName": "ClaimConflictRaised",
      "occurredAt": "2026-08-15T00:59:02.870Z", "claimIds": ["c-42"] }
  ]
}
```

It reports only events touching claims **this session has disposed** (accepted or
contested). That is the point: a short list you can act on, not the firehose you
were already able to get from the slate. `watchedClaims: 0` means you have
disposed nothing, so an empty feed is correct rather than broken.

```ts
let cursor: string | null = null;
setInterval(async () => {
  const url = cursor ? `${feed}?after=${encodeURIComponent(cursor)}` : feed;
  const page = await get(url);
  for (const event of page.events) {
    // A premise you accepted moved. Re-review it before leaning on it again.
  }
  cursor = page.cursor;
}, 30_000);
```

- The cursor is a keyset on `(occurredAt, id)`, so two events in the same
  millisecond cannot be skipped.
- **An empty page does not advance the cursor**, so an idle poll cannot step over
  an event arriving in that instant.
- **An unknown cursor is a 422**, not a silent restart. Restarting would replay
  everything; skipping ahead would lose everything.
- `limit` defaults to 50, ceiling 200; `hasMore` tells you to page again.

**What reaches your feed:** anything naming a claim you disposed — claim updates,
evidence, verifications, justification sets, relationship edges, citations,
conflicts, sweep demotions — and `LeaseAcquired` / `LeaseReleased` on a claim,
which is how you learn someone has started work on your premise.

---

## Related

- [ADR-0015](../adr/0015-agent-navigable-error-envelope.md) — the error envelope every refusal above uses
- [ADR-0020](../adr/0020-optimistic-concurrency-contract.md) · [ADR-0021](../adr/0021-gate-serialization-and-mandatory-session.md) · [ADR-0022](../adr/0022-per-session-revalidation-and-derived-trust.md) · [ADR-0023](../adr/0023-advisory-leases-and-session-feed.md) — the decisions
- [multi-agent-readiness-plan.md](../history/multi-agent-readiness-plan.md) — S1–S8, complete
- [ledger-integrity.md](./ledger-integrity.md) — what happens to the ledger after the writes land
- [FRAME-VISION.md](../../FRAME-VISION.md) §"Working the Same Map at the Same Time" — the target these answer to
