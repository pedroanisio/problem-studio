---
title: "ADR-0017: Premise Gate Completeness"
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

# ADR-0017: Premise Gate Completeness

| | |
|---|---|
| **Status** | Accepted |
| **Date** | 2026-08-14 |
| **Related** | [ADR-0012](0012-justification-sets.md) (`depends_on` **is** justification), [ADR-0013](0013-attention-and-scale.md) (use-forces-disposition), [ADR-0014](0014-contradiction-merge-and-the-flips.md) (quarantine), [ADR-0016](0016-epistemic-remediation-vocabulary.md) (the remediations these gates emit), [ADR-0006](0006-api-evolution-policy.md) |
| **Scope** | Which write paths the premise gates cover. **Breaking** (strictness flip, major). No new error class, no new remediation. |

## 1. Context

The error-envelope audit's last open finding (F7) claimed use-forces-disposition
and conflict quarantine were *unimplemented*. **That claim was wrong** — both
shipped in ADR-0013 and ADR-0014, and ADR-0016 wired `dispose_claim` and
`resolve_conflict` to them. The audit's grep had missed the gates.

Re-examining what *was* true left a narrower and more serious finding: both
rules hang off **one write path** behind **one guard**, and two bypasses follow
directly. Both were confirmed empirically before any code changed — each
returned `201 Created`:

**Bypass 1 — omit the session.** `enforceUseGate` opened with
`if (frameSessionId == null) return;`, and the quarantine check sat *after* that
return. ADR-0014 says a quarantined claim is "unusable as premises until
resolved" — which is not a statement about sessions. Dropping one optional field
from the request body lifted the quarantine entirely.

**Bypass 2 — use the other edge.** ADR-0012 makes a `depends_on` relationship an
*implicit justification set* with exactly the semantics of an explicit one
(`setsByClaim` in `src/domain/sweep.ts`). The same epistemic act — building on a
claim — was gated through `/justification-sets` and ungated through
`/claim-relationships`.

A gate that a caller can step around by omitting an optional field or by
choosing a different endpoint for the same act is not an enforced invariant. It
is a suggestion with extra steps.

## 2. Decisions

### 2.1 Quarantine is unconditional

`enforceUseGate` is split into two gates with different scopes:

| gate | session-relative? | rationale |
|---|:--:|---|
| `enforceQuarantineGate(members)` | **no** | quarantine is a property of the claim (ADR-0014) |
| `enforceDispositionGate(members, frameSessionId)` | **yes** | "use forces disposition" is session-relative *by definition* (ADR-0013); a session-less write stays ungated, unchanged |

### 2.2 `depends_on` writes pass the premise gates

Because ADR-0012 already treats those edges as justification, gating them adds
no new semantics — it applies the existing rule to the path that was missing it.
`ClaimRelationship` accepts a **transient** `frameSessionId` (never stored,
stripped after the gate, mirroring the ADR-0013 pattern on justification sets)
so a `depends_on` write can opt into the session-relative half.

Both create and update are covered, including a PATCH that turns another edge
type *into* `depends_on` or repoints an existing one at a quarantined claim.

### 2.3 Non-justification edge types stay open

`implies`, `supports`, `contradicts`, `specializes` and `refines` carry no
justification (`setsByClaim` derives sets from `depends_on` alone) and are not
gated. `contradicts` is the load-bearing case: **recording a contradiction is how
a quarantine gets resolved**, so gating it would make quarantine inescapable —
the ledger would deadlock on its own safety rule.

## 3. Consequences — BREAKING (strictness flip, major)

Writes that previously succeeded now return `422 ER:VAL`:

| write | before | after | remediation |
|---|---|---|---|
| justification set with a quarantined member, **no** `frameSessionId` | 201 | 422 | `resolve_conflict` |
| `depends_on` edge onto a quarantined claim | 201 | 422 | `resolve_conflict` |
| `depends_on` edge onto an unreviewed claim, **with** `frameSessionId` | 201 | 422 | `dispose_claim` |

**Migration.** Both refusals are self-describing under ADR-0016: perform the
named remediation and replay the write. A `resolve_conflict` refusal names the
quarantined claims; resolving the `contradicts` edge (`POST
/claim-relationships/{id}/resolve-conflict`, scope repair first) lifts the
quarantine and the identical write then succeeds — pinned by a regression test
that does exactly this. There is no stored-row migration: no existing row is
invalidated, only new writes are constrained.

Callers who deliberately want the ungated behaviour for a **disposition** (not a
quarantine) may simply omit `frameSessionId`, exactly as before. There is no
opt-out for quarantine, which is the point of this ADR.

Additive, non-breaking: `ClaimRelationship.frameSessionId` (transient, optional).

## 4. Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Gate every relationship type | Would gate `contradicts`, making a quarantine impossible to resolve — the ledger deadlocks on its own rule. §2.3. |
| Make quarantine session-relative for consistency | Contradicts ADR-0014's plain text and would keep the bypass: quarantine would remain liftable by omitting a field. |
| Require `frameSessionId` on `depends_on` writes | Would break every session-less caller and contradict ADR-0013's "session-less writes are ungated". The transient opt-in preserves that contract. |
| Leave it and document the bypass | A documented bypass is still a bypass. The VISION's whole point is that the ledger *stops* an agent from leaning on what it may not lean on. |

## 5. Verification

`test/routes/premise-gate-completeness.test.ts` (12 cases): both bypasses as
red-first failures, the session-less clean write still succeeding, the
non-justification edge types staying open (including `contradicts` onto a
quarantined claim), the transient field never stored, both update paths, and a
full followable cycle — refusal → `resolve_conflict` → resolution → the same
write accepted.
