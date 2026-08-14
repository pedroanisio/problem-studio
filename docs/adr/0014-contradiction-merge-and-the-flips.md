---
title: "ADR-0014: Contradiction, Merge, and the Flips (VISION v2 Parity, Batch 4 — v5.0.0)"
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

# ADR-0014: Contradiction, Merge, and the Flips (VISION v2 Parity, Batch 4 — v5.0.0)

| | |
|---|---|
| **Status** | Accepted (operator-approved four-batch plan; directive: Batch 4, strict TDD) |
| **Date** | 2026-08-14 |
| **Related** | [`FRAME-VISION.md`](../../FRAME-VISION.md) v2 §"Contradiction Is an Event", §"Merging Maps", the flip schedule from ADR-0011; ADR-0013 (the quarantine machinery reuses forced review) |
| **Scope** | Conflict events + quarantine + resolution, problem merge, and the strictness flips. The parity program's final batch. |

## 1. Contradiction is an event

- Asserting a **`contradicts`** claim-relationship (the vocabulary's existing
  edge — VISION's `conflicts_with` maps onto it, recorded in the alignment)
  fires `ClaimConflictRaised` and **quarantines both claims**
  (`Claim.quarantined`, system-set): quarantined claims cannot serve as
  premises regardless of session disposition (quarantine outranks acceptance)
  and join the slate's review queue.
- **Resolution** — `POST /claim-relationships/{id}/resolve-conflict` with
  `scope-repair | supersession | refutation` (in that order of preference:
  refutation is reserved for claims false within their own stated scope).
  Recorded on the edge itself (`conflictResolution`/`conflictResolvedAt`) so
  the conflict cannot silently recur — an already-resolved edge refuses
  re-resolution; a recurrence is a NEW edge. Quarantine lifts per claim only
  when no other unresolved conflict holds it. `ClaimConflictResolved` fires.
- **Mechanical detection** (`findPotentialConflicts`): claims sharing
  subject+predicate with differing objects, not already linked — reported by
  the sweep (`potentialConflicts`) and at merge. Detection cannot be complete
  (contradiction is undecidable in general); this is the decidable slice.

## 2. Merging maps

`POST /problems/{id}/merge {fromProblemId}` — union **by content hash**
(the dedup canonical hash), never by name: duplicates deduplicate with
attribution; new claims copy with provenance naming the source problem and
claim, arrive **dirty** (review queue) and unreviewed in every session —
merge grants provenance, not acceptance. Conflict checks run at merge.
The source problem is preserved untouched. **Scope**: claims are the map's
nodes; full-graph merge (evidence, sets, obstructions) is recorded future
work, not silently claimed.

## 3. The flips (why this is 5.0.0)

- **Falsifier is required at claim admission.** The Batch-1 grace period ends
  as scheduled: a claim without an operational falsifier is a 422. The
  anti-restatement gate was refined during the flip (containment only counts
  for statements ≥ 12 normalized chars — a two-word statement is a substring
  of almost any honest falsifier).
- **`minStrength` gates verification**: a claim declaring its evidence bar
  cannot reach VRF/DRV on weaker support (422 naming the bar).
- **Migration**: pre-5.0.0 fixtures/imports receive a MARKED placeholder
  falsifier ("falsifier not yet stated — restate before contest") through the
  loaders — flagged, lint-visible, never silent. Existing DB rows keep their
  NULL falsifiers and surface in the sweep's `falsifiers.missing` lint; only
  NEW admissions are gated. RE-CRT 6.2 precedent: strictness-increasing
  closures are the point.
- **Release note**: the plan's 4.8.0→5.0.0 two-step was collapsed into one
  v5.0.0 release — the features and flips share one tree and one test suite;
  splitting the tag would have manufactured an untested intermediate state.
- **Not flipped** (recorded): verifier-canary gating (no canary data exists
  yet); derived promotion via sets (ADR-0012 §2); scope-integrity statement
  immutability (subsumable under supersession discipline; revisit on demand).

## 4. Consequences

- **v5.0.0, breaking**: `ClaimCreate.falsifier` is required. Everything else
  in the batch is additive (quarantine/minStrength fields, two routes, three
  events, `potentialConflicts` in the sweep report, `MergeResult`).
- The parity program (Batches 1–4, ADRs 0011–0014) is COMPLETE against
  FRAME-VISION v2 as committed at 4.5.0. The remaining recorded non-flips
  above are the whole residue.
