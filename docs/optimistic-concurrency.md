---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-14"
---

# Conditional writes (`If-Match` / `ETag`)

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

**The row's `version` is its entity tag.** Read it, echo it, and your write
applies only while the row is still where you left it.

Decision record: [ADR-0020](./adr/0020-optimistic-concurrency-contract.md).

---

## The contract in one table

| You send | You get | What to do |
|---|---|---|
| no `If-Match` | the write applies unconditionally | Nothing. This is legitimate — and it is what you should **not** do when another agent may be writing the same row. |
| `If-Match: "3"` and the row is at 3 | `200` + `ETag: "4"` | Keep the new ETag for your next write. |
| `If-Match: "3"` and the row has moved | `409` `version_conflict`, `retryable: true` | Re-read, re-apply your change to the fresh row, retry. |
| `If-Match: garbage` | `412` `precondition_failed`, `retryable: false` | Fix your client. Never retried automatically. |
| `If-Match` on a row with no `version` | `412` | Retry without the header. Only `/claim-audit-log` is affected. |

All three ETag spellings are accepted: `"3"`, `W/"3"`, and a bare `3`.

## Where it applies

- **Every** `PATCH /<resource>/{id}` and `DELETE /<resource>/{id}` on the CRUD
  surface, for all 45 entities that carry a `version` column.
- `POST /questions/{id}/resolve`.
- `ETag` is returned on `GET /<resource>/{id}`, `POST /<resource>`, and every
  successful conditional write.

`ClaimAuditLog` has no `version` column, so `/claim-audit-log` participates in
none of this — and its OpenAPI declares no `If-Match`, so you will not be
offered a parameter that can only fail.

## Read → modify → write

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

## Retrying correctly

The agent contract is unchanged: **branch on `code`, dispatch on
`remediation.action`, retry iff `retryable`.** A `409` here carries
`reread_retry`, and that is meant literally — re-read the row, re-apply your
change on top of what is now there, and send the *new* ETag.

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

## What this does not protect — and what now does

`If-Match` guards **one row**. It does not make a multi-row invariant safe.

Two agents can each add a justification set that is acyclic on its own and
jointly forms a cycle: the two writes touch different rows, so neither ETag is
stale. Row-level OCC cannot see that class of race at all.

**As of v8.0.0 that race is closed by a different mechanism** — a gated write
takes a lock on its *problem* before reading the graph, so the second writer
waits, then sees the truth and is refused on the merits
([ADR-0021](./adr/0021-gate-serialization-and-mandatory-session.md)). The two
mechanisms compose and neither replaces the other:

| Failure | Guarded by |
|---|---|
| Two writers overwrite the same row; one is silently lost | `If-Match` (this document) |
| Two writers to different rows jointly break a problem's invariant | the problem lock (ADR-0021) |
| A write leans on a claim nobody reviewed | the acting session ([premise-sessions.md](./premise-sessions.md)) |

Still true: a `200` here proves your row was not clobbered. It does not prove
anything about invariants beyond that row.

## Concurrent agents: use the header

For a single operator, omitting `If-Match` is harmless. For **N agents on one
ledger it is the difference between a refusal and a silent loss** — the write
still returns `200`, the version still increments, and the audit trail still
looks intact. Nothing downstream can tell you it happened.

Send the header.

---

## Related

- [ADR-0020](./adr/0020-optimistic-concurrency-contract.md) — the decision and its ordering constraints
- [ADR-0015](./adr/0015-agent-navigable-error-envelope.md) — the error envelope agents dispatch on
- [multi-agent-readiness-plan.md](./multi-agent-readiness-plan.md) — S1/S2 (this) and what remains
- [README.md](../README.md) — repository overview
