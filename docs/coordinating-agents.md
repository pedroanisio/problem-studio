---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-15"
---

# Working alongside other agents

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

Two things you can do that you could not before **v9.1.0**: say what you are
working on, and find out what changed under you.

Decision record: [ADR-0023](./adr/0023-advisory-leases-and-session-feed.md).

---

## Leases: saying what you are working on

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

### What a lease is not

It is not a permission. No write path consults it, and
`test/architecture/leases-are-advisory.test.ts` fails the build if that ever
changes. Do not design a workflow that depends on a lease keeping someone out —
it will not, and the day it did, a forgotten lease would strand the ledger.

## The feed: finding out what changed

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
were already able to get from the slate.

`watchedClaims: 0` means you have disposed nothing, so an empty feed is correct
rather than broken.

### Polling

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

### What reaches your feed

Anything naming a claim you disposed: claim updates, evidence, verifications,
justification sets, relationship edges, citations, conflicts, sweep demotions —
and `LeaseAcquired` / `LeaseReleased` on a claim, which is how you learn someone
has started work on your premise.

## How this fits the rest

| Concern | Mechanism |
|---|---|
| Two writers, one row | `If-Match` / `ETag` — [optimistic-concurrency.md](./optimistic-concurrency.md) |
| Two writers, one problem's invariant | the problem lock — [ADR-0021](./adr/0021-gate-serialization-and-mandatory-session.md) |
| Leaning on something unreviewed | the premise gate — [premise-sessions.md](./premise-sessions.md) |
| What *I* must re-review | the session watermark — [session-review-queue.md](./session-review-queue.md) |
| Not duplicating work | **leases** (this document) |
| Learning my premises moved | **the feed** (this document) |

The first four are enforced. The last two are **coordination**: they make other
agents visible. They do not make anything safe on their own — the gates above do
that.

---

## Related

- [ADR-0023](./adr/0023-advisory-leases-and-session-feed.md) — the decision, and why a lease authorizes nothing
- [multi-agent-readiness-plan.md](./multi-agent-readiness-plan.md) — S1–S8, now complete
- [README.md](../README.md) — repository overview
