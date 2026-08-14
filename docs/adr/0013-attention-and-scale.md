---
title: "ADR-0013: Attention & Scale (VISION v2 Parity, Batch 3)"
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

# ADR-0013: Attention & Scale (VISION v2 Parity, Batch 3)

| | |
|---|---|
| **Status** | Accepted (operator-approved four-batch plan; directive: Batch 3, strict TDD) |
| **Date** | 2026-08-14 |
| **Related** | [`FRAME-VISION.md`](../../FRAME-VISION.md) v2 §"Review Must Be Bounded to Be Real" + §Enumeration (two mechanisms), ADR-0012 (the set structure dirty propagation traverses), ADR-0009 (the sweep this bounds) |
| **Scope** | Criticality, dirty propagation, the bounded review queue, use-forces-disposition, budgeted resumable sweeps |

## 1. Decision

1. **Criticality** — `Claim.critical` (authored boolean). **Dirty** —
   `Claim.dirty`/`dirtiedAt` are SYSTEM-SET, never authored: any evidence
   write, justification-set write, or claim PATCH marks the claim and its
   reverse-reachable dependents (through sets ∪ `depends_on`) dirty. The
   sweep's revalidation clears the flags — this is the cheap, continuous half
   of the VISION's two mechanisms.
2. **The bounded review queue** — the slate gains `reviewQueue = critical ∪
   dirty`. Everything else loads `unreviewed` — and stays honest because of:
3. **Use forces disposition** — a justification-set write that DECLARES its
   acting `frameSessionId` (transient field, stripped before storage) is
   refused (422, naming the members) unless every member is `accepted` in
   that session; a `contested` member is quarantined. Session-less writes are
   ungated — the rule is session-relative by definition. **"Task-touched" is
   realized mechanically by this gate**: what the session's work touches is
   exactly what it must review first; no task-declaration field is needed.
4. **Budgeted, resumable sweeps** — `sweep({budget})` bounds the EXTERNAL
   re-verification work (quotation rechecks), oldest-verification-first.
   **The frontier is the state itself**: rechecked quotations carry new
   stamps and sort last next run; unprocessed claims keep their dirty flags.
   Structural derivation (demotions, lints) always runs complete — the
   report says `coverage: partial` with `frontier.quotationsRemaining`;
   partial is never reported as full.

## 2. Decisions recorded

- Dirty cascade fires on the AUTHORED write paths (evidence, sets, claim
  PATCH); the sweep's own derived demotions do not re-dirty (the sweep is
  the revalidation).
- The use-gate covers justification-set writes — the act of *building on* a
  claim. Extending it to `depends_on` relationship writes is deliberate
  future scope if practice shows sets don't subsume that path.
- Budget unit = one external recheck. If a future verifier-executor lands
  (the recorded XL gap), its runs join the same budget.

## 3. Consequences

- Additive minor (4.7.0); migration `0040` (three claim columns). Sweep
  report gains `coverage` + `frontier` (required); slate gains `reviewQueue`
  (required) — consumers re-pin in this release's SDK cycle.
- Batch 4 (contradiction quarantine) will reuse the same forced-disposition
  machinery the use-gate reads.
