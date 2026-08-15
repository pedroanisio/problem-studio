---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-15"
---

# What a session must review

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

**Your review queue is yours.** Another agent sweeping the same problem no
longer empties it.

Decision record: [ADR-0022](./adr/0022-per-session-revalidation-and-derived-trust.md).
Behaviour change as of **v9.0.0**.

---

## The queue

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

## The watermark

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

## What changed, concretely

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

## The bound worth knowing

**A session's queue is the changes since it opened.** A claim changed *before*
your session started is not in your queue.

That is deliberate, and it is safe: those claims are still `unreviewed` for you,
and the premise gate ([premise-sessions.md](./premise-sessions.md)) refuses any
write that leans on them. The queue tells you what to look at first; the gate is
what actually stops you building on something you never checked.

If you want a session to consider older changes, open it with an earlier
`startedAt`, or sweep once to establish a watermark and work forward from there.

## After an upgrade

Sessions that existed before v9.0.0 have no watermark and fall back to
`startedAt`, so a long-running session's first slate may list **more** claims
than it did before. That is the correct direction — over-report, never
under-report — and it settles on that session's first sweep.

---

## Related

- [ADR-0022](./adr/0022-per-session-revalidation-and-derived-trust.md) — the decision
- [ADR-0013](./adr/0013-attention-and-scale.md) — bounded review
- [premise-sessions.md](./premise-sessions.md) — the gate that makes the queue a hint rather than the safety net
- [derived-agent-trust.md](./derived-agent-trust.md) — the other half of v9.0.0
- [README.md](../README.md) — repository overview
