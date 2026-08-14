---
title: "ADR-0009: The Enumeration Sweep (ADR-0007 Phase 3)"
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

# ADR-0009: The Enumeration Sweep (ADR-0007 Phase 3)

| | |
|---|---|
| **Status** | Accepted (operator directive: implement the final one-flow phase, strict TDD) |
| **Date** | 2026-08-14 |
| **Related** | [`FRAME-VISION.md`](../../FRAME-VISION.md) §Enumeration / `proved_now`, [ADR-0007](./0007-frame-recrt-one-flow.md) (declares this phase), [ADR-0003](./0003-claim-transition-matrix.md) (the authored matrix this ADR deliberately does NOT relax), [ADR-0005](./0005-resolvable-evidence.md) (the verifier this sweep re-runs), [ADR-0008](./0008-grounded-obstruction-triage.md), `src/domain/sweep.ts`, `src/application/frame/sweep.ts` |
| **Scope** | `POST /problems/{id}/sweep` — periodic full re-validation with automatic demotion |

## 1. Context

FRAME-VISION's fourth precept: *"Review must be sufficiently complete that no
unsupported conclusion survives through inertia"* — `proved` means *supported by
the currently valid evidence graph*, and a claim that was once proved may
return to `open`. Before this ADR nothing in the API could do that: checks were
point-in-time, and the ADR-0003 matrix (correctly) forbids clients from
un-verifying a claim.

## 2. Decision

**One operation, three acts** (`POST /problems/{id}/sweep`, tenant realm,
write roles, optional `{frameSessionId}` body):

1. **Re-verify** — every quotation with a `sourceLocator` that was previously
   resolved is re-checked against its live source, exactly under the ADR-0005
   law: a mismatch is recorded (new GT-4 gate record + re-stamp) as honestly
   as a match; an **unreachable source records nothing** and is *reported*
   (`quotations.unreachable`), never silently skipped. `rechecked` counts
   attempts (`matched + mismatched + unreachable`).
2. **Demote** — `planSweepDemotions` (pure, `src/domain/sweep.ts`) traverses
   the `depends_on` DAG: every `VRF`/`DRV` claim whose justification reaches an
   invalid node (quality `RFT`, or lifecycle `refuted`/`superseded`) is demoted
   to `OPN`, with the invalid roots recorded as `causes`. Only `depends_on`
   edges propagate; other relationship types are not justification.
3. **Record** — with a `frameSessionId`, every demoted claim receives a
   `contested` SessionAssessment on that session (Phase 1 machinery), with the
   causes in the rationale: *the sweep reopens claims; it does not bury them.*

**Demotion is a system derivation, not an authored transition.** The ADR-0003
matrix still refuses a client PATCH of `VRF → OPN` (pinned by test); the sweep
changes the same column through its own audited path — GT-3 gate record per
demotion (`tool: TL:STO`, `producesEvidence: E:DRV`, query naming the
dependency path) plus a `ClaimDemoted` event, and a `SweepCompleted` event per
run. Precedent: `recomputeProblemVerdict` and the derived frontier — FRAME has
always distinguished what the system derives from what agents may author.

## 3. Deliberate scope decisions

- **Refuted/superseded roots only.** The VISION's stronger "weakest-link cap"
  (a parent may never exceed its weakest dependency — e.g. VRF atop CNJ) is
  NOT enforced yet: applied retroactively it would demote legitimately
  verified claims en masse in existing ledgers. It needs its own
  migration/announcement cycle if adopted.
- **Trial-artifact receipts are not re-hashed.** The server does not hold the
  bundles; receipt re-verification is operator tooling (RE-CRT bundle
  discipline), out of API scope.
- **No scheduler.** The sweep is an operation, not a daemon; cadence belongs
  to the operator (cron, MCP tool call, session ritual). Idempotent on a
  healthy ledger — a second sweep reports zero.
- **Stale-bypass flagging** (ADR-0008 §2.5) rides a later sweep extension.

## 4. Consequences

- Additive minor (4.3.0): one route, two events, no schema migration.
- The clean-slate loop closes: sweep → contested dispositions → slate shows
  what the sweep reopened → investigation → evidence moves the claim.
- SDK gains `ProblemClient.sweep()`; MCP gains the `problem_sweep` tool.
