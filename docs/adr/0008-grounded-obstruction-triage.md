---
title: "ADR-0008: Grounded Obstruction Triage (ADR-0007 Phase 2)"
status: accepted
date: "2026-08-13"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5 via Claude Code"
  date: "2026-08-13"
---

# ADR-0008: Grounded Obstruction Triage (ADR-0007 Phase 2)

| | |
|---|---|
| **Status** | Accepted (operator directive 2026-08-13: implement the first remaining one-flow phase, strict TDD) |
| **Date** | 2026-08-13 |
| **Related** | [ADR-0007](./0007-frame-recrt-one-flow.md) (declares this phase), [`re-crt.ttl`](../../static/refs/schemas/re-crt.ttl) §4.9/§1.7 + v6.0/v6.1 corrections, [`frame-recrt-align.ttl`](../../static/refs/schemas/frame-recrt-align.ttl), `src/domain/frame-core.ts` (`deriveFrontier`, `obstructionTriageErrors`), Dung 1995 ([doi:10.1016/0004-3702(94)00041-X](https://doi.org/10.1016/0004-3702(94)00041-X)), Caminada 2006 ([doi:10.1007/11853886_11](https://doi.org/10.1007/11853886_11)) |
| **Scope** | The obstruction model gains RE-CRT's bypass/defeat structure; the frontier derivation becomes the grounded labelling |

## 1. Context

Before this ADR, an obstruction could only *block* (`severity: Blocking |
Partial`, `blocks[]`), and `deriveFrontier` mapped that to `FR:DED` / `FR:BLK`.
When a researcher found a way around a barrier there was no way to record it as
structure — the direction stayed dead until someone re-authored the obstruction,
violating the derived-never-authored rule and losing the reasoning path
(FRAME-VISION: preserve the path, not just the conclusion).

RE-CRT solves exactly this with its obstruction DAG: **bypasses attack
barriers** (`bypassDefeatsBarrier`), and the open-leaf triage is the grounded
labelling of the induced argumentation framework (Dung/Caminada), with two
hard-won corrections this ADR inherits deliberately:

- **6.0**: reinstatement is **universal and barrier-tethered** — a target is
  reinstated only when *every* active barrier on it is defeated (the
  existential test mis-classified a leaf blocked by two barriers with only one
  defeated).
- **6.1**: the defeat relation is **bipartite** — only (open-)bypasses attack,
  only (conditional) barriers are attacked. This restores exact grounded
  equivalence *and* makes defeat cycles structurally impossible, so no cycle
  check is needed and the classification is always total.

## 2. Decision

1. **The severity axis IS the RE-CRT type axis.** `obstructionSeverity` gains
   `Bypass` (validated, β = 0) and `OpenBypass` (unvalidated). Alignment:
   `Blocking ≅ OT_barrier`, `Partial ≅ OT_conditional_barrier`,
   `Bypass ≅ OT_bypass`, `OpenBypass ≅ OT_open_bypass`.
2. **New columns**: `blockingStrength` (β, optional numeric in [0,1]) and
   `defeats: string[]` (STRICT array references to obstructions).
3. **Write-time invariants** (`obstructionTriageErrors` + a factory lookup —
   the application-layer form of RE-CRT's SHACL shapes; a SHACL-invalid graph
   can never be stored):
   - type↔β: `Blocking → β = 1`, `Partial → β ∈ (0,1)`, `Bypass → β = 0`,
     `OpenBypass` free; β optional everywhere (legacy rows carry none).
   - bipartite defeat: `defeats[]` only on `(Open)Bypass` rows; every target
     must be a `Blocking | Partial` row (checked with a lookup on create AND
     update, so a PATCH cannot smuggle a violation).
   - bypasses never block: `blocks` must be empty on `(Open)Bypass` rows —
     the attack edge is `defeats`, not `blocks`.
4. **Grounded derivation** (`deriveFrontier`): only **validated** bypasses
   defeat. A defeated barrier stops blocking and marks its targets `FR:RTY`
   (reinstated ≅ `BlockedButBypassed`); any undefeated barrier governs instead
   (`FR:DED`/`FR:BLK` ≅ `BlockedNoBypass`); `OpenBypass` defeats are recorded
   but inert until promotion. Trial-outcome overrides are unchanged. The
   basis of a reinstated entry names both the barriers and their defeaters —
   the reasoning path is preserved.
5. **Known limitation (recorded, not hidden)**: re-pointing severity of a row
   that is the *target* of existing defeat edges (barrier → bypass) is not yet
   refused — it requires a reverse-array lookup; the derivation simply ignores
   such stale edges (a bypass target that is not Blocking/Partial never blocks
   anything). Candidate for the Phase 3 sweep to flag.

## 3. Consequences

- Additive minor (4.2.0): new enum values, new optional fields, a new derived
  status reachable only from new-style data. Old rows derive exactly as before
  (pinned by regression cases in `test/unit/frame-core-triage.test.ts`).
- The alignment bridge now asserts the adoption (`FR:RTY ≅ BlockedButBypassed`)
  instead of declaring the gap; its guard pins the universal-reinstatement
  wording.
- SDK/MCP inherit the capability through the generated schemas (severity enum,
  `blockingStrength`, `defeats`) — no new client methods; the frontier
  read-model's `FR:RTY` entries flow through the existing surface.
- Phase 3 (enumeration sweep) can now treat "reinstated" as a first-class
  signal: a sweep that finds every barrier on a dead direction defeated has a
  concrete, derived reason to propose resumption.
