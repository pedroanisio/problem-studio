---
title: "ADR-0020: Optimistic Concurrency — the Row Version IS the ETag (v7.5.0)"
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

# ADR-0020: Optimistic Concurrency — the Row Version IS the ETag (v7.5.0)

| | |
|---|---|
| **Status** | Accepted |
| **Date** | 2026-08-14 |
| **Scope** | Every `PATCH`/`DELETE` on the uniform CRUD surface, `POST /questions/{id}/resolve`. No schema change. |
| **Plan** | [multi-agent-readiness-plan.md](../history/multi-agent-readiness-plan.md) steps S1–S2 |

## 1. The defect this closes

`src/generated/middleware/concurrency.ts` has exported `readIfMatch`,
`ensureMatch` and `writeETag` — with **full unit-test coverage** — since the
error-envelope work. It had **zero call sites**. It was tested dead code, which
is the most expensive kind: it reads, in review, exactly like a working guard.

Two consequences, both silent:

1. **The generic `PATCH` could not fail on concurrency.** It bumped
   `version` unconditionally, so two agents patching one row produced two `200`s
   and one lost write — with the version column still incrementing, so the audit
   trail looked intact. Nothing in the response distinguished the winner from
   the loser.
2. **`ResolveQuestion` had its own parser, and that parser passed on garbage.**
   Its guard was `Number.isInteger(Number(raw))`. `Number("not-an-etag")` is
   `NaN`, `Number.isInteger(NaN)` is `false` — so a **malformed** `If-Match`
   skipped the check and the write proceeded unchecked. A caller who believed it
   was writing conditionally was writing unconditionally.

Defect 2 is the argument for this ADR's central rule. Divergence is the defect:
a second implementation of a grammar is a second grammar, and the weaker one
wins silently, because nothing ever reports that the strong one was bypassed.

## 2. The decision

**The row's `version` IS its entity tag.** There is no separate ETag store, no
hash, no `updated_at` comparison.

- Every read and every successful write returns `ETag: "<version>"`.
- A write may echo it in `If-Match` to become conditional.
- **Exactly one implementation** of the If-Match grammar exists, in
  `concurrency.ts`. `test/architecture/occ-single-implementation.test.ts` fails
  the build if any other source file reads the header, hand-rolls the grammar,
  or writes the `ETag` response header directly.

### The four cases, and why each is what it is

| `If-Match` | Result | Why |
|---|---|---|
| absent | unconditional write | Legitimate, and the documented contract of `readIfMatch`. Making it an error would break every existing caller to punish none of them — the header is how a *concurrent* agent opts in, not a universal requirement. |
| matching | write applies | — |
| stale | **409** `version_conflict`, `retryable: true`, `remediation.action: reread_retry` | The agent contract already dispatches on this class. A stale writer is told the one thing it needs: re-read, re-apply, retry. |
| malformed | **412** `precondition_failed`, `retryable: false` | RFC 7232 §3.1. Never silently ignored — that ignoring *was* the defect. |
| supplied, but the row carries no `version` | **412** | A precondition the server cannot evaluate must not pass by default. Exactly one CRUD entity is affected (`ClaimAuditLog`); its OpenAPI declares no `If-Match`, so the parameter is never advertised where it can only fail. |

## 3. Ordering, which is the part that is easy to get wrong

Two placements are load-bearing and neither is arbitrary.

**The precondition is read AFTER the idempotency replay short-circuit.** A
replayed outcome is the *earlier* write's result, not a new one. Gating it on a
version the caller has since moved past would 409 a replay that is by definition
already applied — turning idempotency from a safety property into a liability.

**The precondition is adjudicated BEFORE any FRAME gate runs.** `version_conflict`
is retryable; a gate refusal is not. Adjudicating the precondition first means a
stale writer is told to re-read, and is never sent chasing an epistemic
remediation (`add_evidence`, `record_verification`) it does not actually need —
its write was never going to apply. It also means a stale writer costs the
server nothing: no gate query, no acyclicity walk.

Both orderings are pinned by tests in
`test/routes/crud-occ-integration.test.ts`.

## 4. `DELETE` is guarded too

A lost `DELETE` is at least as destructive as a lost `UPDATE`, and RFC 7232
applies `If-Match` to any unsafe method. The delete path previously read the row
only when tenancy required it; it now reads it whenever tenancy **or** a supplied
`If-Match` needs it. Callers that send no header are unaffected.

## 5. What this does NOT do

This is **not** a fix for the read-then-write races inside the FRAME gates
themselves. `enforceUseGate`, `enforceMinStrength` and
`enforceJustificationAcyclicity` still check and then write under default
isolation, so two concurrent writes can each pass a gate and jointly violate the
invariant it enforces. Row-level OCC cannot see that: the two writes touch
different rows.

That is step **S3** of the plan (serializable transactions), and it is
deliberately a separate change. Claiming this ADR closes it would be the
overclaim the ledger exists to prevent.

## 6. Consequences

**Positive**

- The lost-update failure mode is gone from the CRUD surface, and it fails loudly.
- The malformed-header bypass is gone, and cannot be reintroduced without failing the build.
- `concurrency.ts` goes from 0 call sites to live on every entity; coverage 100 %.
- Agents get a retryable refusal with a remediation they can act on without reading prose.

**Negative / accepted**

- A caller that previously sent a malformed `If-Match` and succeeded now gets 412.
  That caller was never getting the guarantee it asked for; failing is the fix.
- Conditional `DELETE` now costs one extra row read when `If-Match` is supplied.
- OCC is per-row. Cross-row invariants remain unprotected until S3.

## 7. Migration

**No schema change. No migration to run.** Existing callers that never sent
`If-Match` are unaffected — every route behaves exactly as before.

To adopt conditional writes: read the `ETag`, echo it in `If-Match`, and handle
`409` by re-reading and retrying. See
[docs/guides/multi-agent.md](../guides/multi-agent.md#conditional-writes-if-match--etag).
