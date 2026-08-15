---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-14"
---

# Writing a premise: the acting session

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

**If your write leans on a claim, it must say which session is doing the
leaning — and that session must have reviewed the claim first.**

Decision record: [ADR-0021](./adr/0021-gate-serialization-and-mandatory-session.md).
Breaking as of **v8.0.0**.

---

## Which writes are premise-bearing

| Write | Session required? |
|---|---|
| `POST` / `PATCH /justification-sets` | **yes** — always |
| `POST` / `PATCH /claim-relationships` with `type: depends_on` | **yes** |
| `POST` / `PATCH /claim-relationships` with `contradicts`, `implies`, `supports` | no — and no session is stored |
| `POST /claims`, `/evidence`, `/verifications` | no |

`depends_on` is included because [ADR-0012](./adr/0012-justification-sets.md)
derives an implicit justification set from exactly those edges — it is the same
epistemic act through a different endpoint.

`contradicts` is excluded on purpose: recording a contradiction is how a
quarantine gets *resolved*, so gating it would make quarantine inescapable.

## The three-step flow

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
`unreviewed` in your session. Inheriting the record is not inheriting belief.

## The two refusals, and what each means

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
identical write.

An agent already branching on `dispose_claim` handles both — it only has to
notice whether `frameSessionId` came back.

## What gets recorded

`frameSessionId` is now stored on the row, so the ledger can answer *which
session leaned on this claim*:

```bash
curl -s $API/justification-sets/$ID -H "$AUTH" | jq .frameSessionId
# "fs-7"
```

It is null on rows written before v8.0.0, and on `contradicts` edges — a session
there would imply a review that never happened.

## Migration from ≤ 7.5.0

**No data migration.** The column is additive and nullable; nothing is
backfilled. A `NOT NULL` was deliberately **not** applied: it would require
inventing a session for historical rows, which is exactly the fabricated
provenance this system exists to prevent. Old rows keep a null session and are
honest about it.

What you must change is **client code on two write paths**. If you are a single
operator writing sequentially, the cheapest correct adaptation is to open one
session per working session and dispose premises as you go — which is the
workflow the model always intended.

## Concurrency: what the gate does and does not guarantee

Gated writes now take a lock on the **problem** before reading, so two agents
cannot both pass a gate that they jointly violate. Concurrent writes to
*different* problems are unaffected.

This is problem-scoped. It composes with, and does not replace,
[the row-level `If-Match` contract](./optimistic-concurrency.md): OCC protects a
single row from a lost update, the gate lock protects a problem's graph from a
jointly-illegal pair.

Note one ordering cost: a session-less write that would *also* close a cycle
reports `session-required` first and the cycle only on the retry. Two round
trips. See [ADR-0021 §4](./adr/0021-gate-serialization-and-mandatory-session.md).

---

## Related

- [ADR-0021](./adr/0021-gate-serialization-and-mandatory-session.md) — the decision
- [ADR-0013](./adr/0013-attention-and-scale.md) — bounded review; "use forces disposition"
- [ADR-0017](./adr/0017-premise-gate-completeness.md) — why `depends_on` is gated and `contradicts` is not
- [optimistic-concurrency.md](./optimistic-concurrency.md) — the row-level contract
- [multi-agent-readiness-plan.md](./multi-agent-readiness-plan.md) — S3/S4 (this) and what remains
- [README.md](../README.md) — repository overview
