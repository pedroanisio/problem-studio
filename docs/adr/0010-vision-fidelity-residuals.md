---
title: "ADR-0010: Vision-Fidelity Residuals"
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
  generated_by: "Claude Fable 5 via Claude Code"
  date: "2026-08-14"
---

# ADR-0010: Vision-Fidelity Residuals

| | |
|---|---|
| **Status** | Accepted (operator directive: implement the remaining recorded gap items, strict TDD) |
| **Date** | 2026-08-14 |
| **Related** | [`FRAME-VISION.md`](../../FRAME-VISION.md), [ADR-0007](./0007-frame-recrt-one-flow.md) (the map), [ADR-0008](./0008-grounded-obstruction-triage.md) §2.5, [ADR-0009](./0009-enumeration-sweep.md) §3 (both record the deferrals this ADR closes), ADR-0004 (receipt discipline) |
| **Scope** | The five residuals every earlier ADR logged: claim validity context, verifier pinning, opt-in weakest-link cap, stale-defeat flagging, brief contestation surfacing |

## 1. What ships (each item names where it was recorded)

1. **Claim validity context** (VISION "Context and Supersession"): claims gain
   optional `assumptions` (string array), `validFrom`, `validUntil` —
   *"claims and evidence should preserve their context"*. `statement` remains
   the proposition and `domainContext` the scope. Absent-when-unset. A claim
   can now say **what it was true of** without waiting for supersession.
2. **Verifier pinning beyond trials** (residual from ADR-0009's "rerun every
   available verifier"): `Verification` rows gain optional `verifierRef`
   (tool/version/commit, free text) and `verifierManifestRoot` (64 lowercase
   hex — the RE-CRT manifest-root discipline of ADR-0004, applied to the
   verifier itself). A future sweep extension can *name* what would have to be
   rerun; a malformed root is a 422, never stored.
3. **Opt-in weakest-link cap** (deferred in ADR-0009 §3, now opt-in):
   `POST /problems/{id}/sweep` accepts `weakestLink: true` — a claim may never
   be more strongly established than its weakest required dependency
   (`VRF` requires all `depends_on` deps `VRF`; `DRV` requires `{VRF, DRV}`),
   evaluated to a **fixpoint** (a demotion weakens the claim above it).
   Default **off**: retroactive enforcement stays a deliberate act, never an
   implicit one. Same audited demotion path as ADR-0009 (GT-3 gates,
   `ClaimDemoted`, contested dispositions).
4. **Stale-defeat flagging** (ADR-0008 §2.5): the sweep report gains
   `staleDefeats` — defeat edges whose target is no longer a
   `Blocking`/`Partial` row. Reported, never mutated: repair is an authored
   act.
5. **Brief contestation surfacing** (residual from ADR-0007 Phase 1): the
   researcher brief gains a `contestation` block — contested claims with
   statement, session count, and rationales — so a session cannot contest
   claims invisibly to the next reader.

## 2. Non-decisions

- No total order over the quality axis is asserted; the weakest-link rule
  names its two requirement sets explicitly and nothing else.
- `validUntil` does not auto-close on supersession — the sweep and
  supersession machinery remain the arbiters of *status*; validity fields are
  *context*, human- or agent-authored.
- Verifier pinning does not (yet) gate `VRF`: requiring pinned verifiers for
  verification records would invalidate every historical row. Candidate for a
  future strictness-increasing release, RE-CRT 6.2-style.

## 3. Consequences

- Additive minor (4.4.0); migration `0036` (five nullable columns, no
  backfill).
- With this, every residual recorded in ADRs 0007–0009 is either shipped or
  explicitly re-recorded above as a non-decision with its reason. The
  gap ledger is empty.
