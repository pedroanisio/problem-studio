---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-15"
---

# An agent's record is derived, not declared

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

**You cannot type an agent's track record. It follows from the claims.**

Decision record: [ADR-0022](./adr/0022-per-session-revalidation-and-derived-trust.md).
Breaking as of **v9.0.0**.

---

## What you get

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

## What you cannot do

```bash
curl -s -X POST $API/agents -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"name":"me","type":"ai_model","trustScore":0.99}'
# 422 validation_failed
```

`trustScore`, `totalAssertions`, `confirmedAssertions`, `refutedAssertions` and
`disputedAssertions` are refused on `POST` **and** `PATCH`. Before v9.0.0 they
were writable and **nothing computed them** — a number you could set to anything,
that no code ever checked or updated.

## `trustScore` is null, on purpose

It is reported absent, not fabricated.

A *count* is a computation. A *score* is a policy: it requires deciding how much
a refutation weighs against a confirmation, whether a dispute counts against an
agent before it resolves, whether recent work counts for more. Those are
judgements about epistemics, not arithmetic over rows.

Inventing a weighting here would have re-created the exact defect this change
removes — an asserted number wearing the costume of a derived one. So the field
is `null` and says why, per this project's rule that gaps are surfaced rather
than stubbed.

**To make it real**, decide the weighting policy and open a follow-up. The
inputs are already correct and complete; only the choice is missing.

## Migration from ≤ 8.0.0

- **No data migration.** The columns still exist; the values are computed on read.
- **Client change:** stop sending those five fields on agent writes. Any client
  that was setting them was writing something nothing consumed.
- **Reading:** the counters now reflect reality rather than whatever was last
  typed. If your dashboard showed a curated `trustScore`, it will now show null.

---

## Related

- [ADR-0022](./adr/0022-per-session-revalidation-and-derived-trust.md) — the decision, including why the score is withheld
- [`PURPOSE.md`](../PURPOSE.md) — "derived, not asserted"; gaps are surfaced, not hidden
- [session-review-queue.md](./session-review-queue.md) — the other half of v9.0.0
- [README.md](../README.md) — repository overview
