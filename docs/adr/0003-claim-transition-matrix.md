---
title: "ADR-0003: Explicit Claim Transition Relation (v1 Behavioral Contract)"
status: accepted
date: "2026-08-13"
deciders: ["FRAME maintainers", "operator"]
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

# ADR-0003: Explicit Claim Transition Relation (v1 Behavioral Contract)

| | |
|---|---|
| **Status** | Accepted |
| **Date** | 2026-08-13 |
| **Deciders** | FRAME maintainers, operator |
| **Related** | [`SURFACE_GAP_AUDIT.md`](../audits/SURFACE_GAP_AUDIT.md) (§4.5), [`static/refs/human-readable/frame-vocabulary.md`](../../static/refs/human-readable/frame-vocabulary.md) (§1.2), `src/domain/frame-core.ts` (`CLAIM_QUALITY_TRANSITIONS`, `claimTransitionErrors`) |
| **Scope** | Which claim state transitions the write path accepts; how the matrix is published |

## 1. Context

The FRAME ontology enumerates claim states (`qualityStatus` ×
`lifecyclePhase`) but declares **no legal transitions** between them. The
surface-gap audit (finding §4.5) recorded the explicit transition relation
`T:(State, Event) → State′` as missing, and the behavioral reconstruction the
audit was run against explicitly recommends making that relation "the next
formal layer of FRAME" rather than encoding it back into OWL.

Before this ADR, any legal state could move to any other legal state via
`PATCH /claims/:id` (with audit + mandatory `changedByAgentId` provenance, but
no restriction on the move itself).

## 2. Decision

Adopt a **minimal, law-derived v1 transition contract**, enforced at the write
path (`claimTransitionErrors`, called by the CRUD factory on every claim state
change) and published live at `GET /frame/vocabulary`
(`transitions.claim_quality_status`) from the same constant the API enforces.

The contract constrains exactly two statuses beyond state legality:

1. **`VRF` exits only via refutation or supersession.** On the active phase,
   `VRF → x` is illegal for `x ∉ {VRF, RFT}`. Rationale: the Verification Law
   already ties `RFT` to counter-evidence (`E:CTR`); any other demotion of
   trusted knowledge is a *correction*, and the system's correction semantics
   are append-only — a new claim supersedes the old one (phase → `SUP`), which
   remains legal from `VRF`.
2. **`RFT` is terminal on `qualityStatus`, even under supersession.** A refuted
   claim never changes status again; its correction is a new claim. This wins
   over the supersession escape hatch.

Every other status (`UNK`, `OPN`, `CNJ`, `DRV`, `ASR`, `RCL`) may move to any
legal state. Creation is an entry, not a transition — the matrix applies only
to updates of existing rows.

Transitions additionally continue to pass the pre-existing laws: state
legality (`isLegalClaimState`), the evidence law (C2,
`assertClaimEvidenceConsistency`), the verification-record clause
(`assertClaimVerificationConsistency`), and mandatory transition provenance
(`changedByAgentId` + `claim_audit_log`). Each accepted transition emits a
`ClaimTransitioned` outbox event.

## 3. Why so few constraints

Constraining only what the enforced laws already entail keeps the contract
research-grounded: the ontology gives no transition axioms, so any richer
matrix would be fabricated structure, not formalization (CLAUDE.md, Behavioral
Constraint 2). The two constraints adopted are direct consequences of
documented semantics — the Verification Law and append-only correction
semantics ("corrections are new trials/claims").

## 4. Consequences

- Demoting an active `VRF` claim (e.g. `VRF → ASR`) now returns 422; the
  lawful paths are refutation with counter-evidence or supersession by a new
  claim.
- `RFT` rows are immutable in status; tooling that "un-refutes" must create a
  new claim instead.
- The matrix is a **v1**: tightening it (e.g. constraining `RCL` or phase
  moves) requires a superseding ADR with a source for each new constraint.
- Consumers can read the live matrix from the vocabulary endpoint; the
  documentation cannot drift from enforcement because both read one constant.

## 5. Verification

- Unit: `test/unit/claim-transition-matrix.test.ts`.
- Route: `test/routes/verification-record-law.test.ts` ("claim transition
  matrix at the route boundary").
- Drift: `GET /frame/vocabulary` serves the enforced constant directly.
