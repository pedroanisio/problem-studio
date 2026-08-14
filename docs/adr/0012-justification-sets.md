---
title: "ADR-0012: Justification Sets (VISION v2 Parity, Batch 2)"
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

# ADR-0012: Justification Sets (VISION v2 Parity, Batch 2)

| | |
|---|---|
| **Status** | Accepted (operator-approved four-batch plan; directive: Batch 2, strict TDD) |
| **Date** | 2026-08-14 |
| **Related** | [`FRAME-VISION.md`](../../FRAME-VISION.md) v2 §Division (justification sets), ADR-0009/0010 (the planner this rewrites), ADR-0011 (the strength tiers this makes load-bearing) |
| **Scope** | Disjunctive justification: the `justification-sets` resource, the set-aware sweep planner, per-set weakest link, and strength propagation |

## 1. Decision

1. **`justification-sets`** (46th CRUD resource): `claimId` + `members[]`
   (STRICT refs to claims) — **AND within a set, OR across a claim's sets.**
   A goal reachable by five routes is settled by any one of them; v1's
   conjunctive-only `depends_on` could not say this.
2. **Explicit overrides implicit — no data migration.** A claim with no
   explicit sets treats its `depends_on` edges as one implicit conjunctive
   set, which IS the v1 semantics: every pre-existing ledger derives
   unchanged (regression-pinned by the entire pre-Batch-2 planner suite).
   A claim with explicit sets is judged by those alone.
3. **Set-aware planner.** A claim is demoted only when *every* set fails
   (contains an invalid or already-demoted member), to a fixpoint. **Causes
   trace to the invalid roots**: "A ← B ← refuted C" names C, not B.
   The weakest-link cap (still opt-in) now evaluates **per set**: one strong
   route carries a VRF claim — fixing the v1 cap's over-reach on disjunctive
   proofs, which is why it stayed opt-in until now.
4. **Acyclicity through sets ∪ depends_on, combined** — self-membership and
   any chain by which a claim would justify itself are 422 at write time
   (cheap to decide, therefore structural — VISION v2 Order).
5. **Strength propagation** (`deriveClaimStrengths`):
   `strength(S) = min(claim's own valid evidence, members' strength_now)`;
   `strength_now = max over complete sets` (falling back to own evidence when
   no route is complete — a route under construction does not erase direct
   support). Order: **witnessed > checked > measured > cited** (the vision's
   tier listing; a citation is never silently equal to a rerun). Surfaced as
   `strengthNow` on slate rows.

## 2. Consequences

- Additive minor (4.6.0); migrations `0038` (table) + `0039` (full RLS
  contract). The sweep loads sets; the slate loads sets + evidence.
- Batch 3's dirty propagation will traverse this same structure; Batch 4's
  min-strength enforcement will read `strengthNow`.
- Not yet done (recorded): `proved` promotion via sets (a set becoming fully
  proved does not auto-promote its claim — promotion remains evidence-gated
  through the ADR-0003 matrix; only *demotion* is derived). Revisit with
  Batch 4 if the operator wants derived promotion.
