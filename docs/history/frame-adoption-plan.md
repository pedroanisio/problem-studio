---
title: FRAME Adoption Plan — converging frame_core onto the FRAME data model
author: Claude (Anthropic), under the system-architect skill
date: 2026-06-04
disclaimer: |
  Nothing in this document should be taken for granted. Any statement, premise,
  or citation not backed by a verifiable reference or a real logical definition
  may be invalid, erroneous, or a hallucination. References are cited in good
  faith; verify them independently. The coverage figures here are grounded in a
  grep-level read of static/refs/schemas/frame-schema.ts + frame-vocabulary.md against
  src/generated/db/schema.ts (2026-06-04); re-verify before relying on them.
status: executed
---

# FRAME Adoption Plan

> **Status: EXECUTED (2026-06-04).** All seven milestones DM-1…DM-7 are
> implemented, committed, and green (migrations `0004`–`0008`; the H(668)
> round-trip in `test/application/frame-archive.hadamard.test.ts` passes). The
> sections below are retained as the **record of what was built and why** — the
> sequencing rationale and ADP-1 remain the authoritative account of the
> decisions. Forward-looking "we will" phrasing should be read as "we did".

## 0. Naming (decided, applied)

- The implemented domain model formerly called **`new_model`** is now
  **`frame_core`** — matching FRAME's own prescription
  (`frame-schema.ts:798`: *"rename internal tag `new_model` → `frame_core`"*). Swept
  across code, docs, the OpenAPI tag, and tests; the reconciliation doc moved to
  [frame-core-reconciliation.md](./frame-core-reconciliation.md).
- FRAME also prescribes renaming the product surface *"Problem Studio" → "FRAME
  Substrate"*. **Out of scope here** (touches repo identity); tracked as a follow-up.

## 0.1 How this plan relates to the other two specs (read this first)

Three documents describe FRAME's backend, on **two orthogonal axes** that were
both, confusingly, called "Phase N". They are not the same axis:

| Axis | Owned by | Unit | Measures |
|---|---|---|---|
| **Capability roadmap** | [product-definition-frame-backend.md](../product/product-definition-frame-backend.md) §7 | **Phase 0–4** | dedup → curated-semantic dedup → RDF/SPARQL/SHACL → reasoning engine → scoring |
| **Reasoning-layer detail** | [phase2-reasoning-layer-spec.md](../architecture/phase2-reasoning-layer-spec.md) | that roadmap's **Phase 2** | the advisory extract/infer/review pipeline |
| **Data-model convergence** | **this plan** | **DM-1 … DM-7** | growing `frame_core`'s schema onto the FRAME formal model |

To kill the collision, **this plan numbers its steps `DM-1 … DM-7`, never "Phase N".**
Three facts reconcile the set:

1. **Capability state is well ahead of this plan.** Per the backend roadmap,
   **Phases 0, 1a, 1, and 2 are SHIPPED** — hash + curated-semantic deduplication,
   the Fuseki RDF mirror with SPARQL 1.1 and SHACL, and the advisory reasoning
   engine (local OWL fragment + canonical-triple extraction) detailed in the
   phase-2 spec. **This plan does not re-litigate any of that**; it rebuilds the
   *data model* those capabilities sit on. The reasoning engine is *done and owned
   elsewhere*, not future.
2. **"FRAME" is one system with two canonical artifacts.** The **product** (FRAME =
   Formulate · Research · Attack · Merge · Evaluate;
   [product-definition-frame.md](../product/product-definition-frame.md)) and its **data
   model / ubiquitous language** (`static/refs/schemas/frame-schema.ts` +
   `frame-vocabulary.md`). `frame_core` is the *current implementation* of that
   model; the DM milestones converge it onto the canonical one. The backend doc
   describes `frame_core` as it stands; `frame-schema.ts` is what it is *measured
   against going forward* — those two statements are compatible, not rival, and
   each sibling doc now carries a pointer saying so.
3. **Coverage** — at this plan's *start*, `frame_core` covered ~15% of the FRAME
   data model (its ~50 entities); with DM-1…DM-7 shipped it is now near-complete.
   That figure was always data-model coverage only, never shipped product
   capability (which, per axis 1, was already substantial).

## 1. The data-model gap (frame_core → frame-schema.ts)

`frame_core` is a structured-research model (problems, claims, facts, works,
evidence, citations, quotations, findings, agents) with the dedup + reasoning
capabilities of axis 1 layered on it. The FRAME **data model** adds a 2-D
epistemic claim state, verdict/clause confidence machinery, a strategy/trial/
obstruction/construction attack history, a structural-scan operator layer, watch
monitors, and two *enforced* invariants (the Verification Law and an acyclic claim
DAG). This was the gap when the plan was written; the table below now records each
area as **shipped**. The one pre-existing alignment was the dedup substrate, which
FRAME's merge/provenance rules (§C6) already assumed.

| FRAME data-model area | Status (frame_core) | Milestone |
|---|---|---|
| 2-D claim state + derived 5-name lifecycle & confidence band | ✅ shipped (`0004`) | **DM-1** |
| Verification Law + acyclic claim DAG (enforced) | ✅ shipped (`0004`) | **DM-2** |
| Clauses, problem/node verdicts, confidence = N_sat/N_crit | ✅ shipped (`0005`) | **DM-3** |
| Obstruction / Construction / Reduction / FormalModel / ClaimRelationship | ✅ shipped (`0006`; DAG in `0004`) | **DM-4** |
| Strategy / Trial / ProposedTrial / GateRecord / StructuralScan / Session | ✅ shipped (`0007`) | **DM-5** |
| WatchCondition / Observation; Work.peerReview; Fact.kind (4-val) | ✅ shipped (`0008`) | **DM-6** |
| H(668) attack history round-trips without loss | ✅ proven (`frame-archive.ts` + test) | **DM-7** |
| Dedup substrate (merge/provenance, §C6) | ✅ present (pre-existing) | leveraged throughout |

### 1.1 Build-2 additive contract pass (2026-06-05)

FRAME build-2 is adopted as an additive refinement over the executed DM plan:
`E:COD` is now a code-artifact evidence tier, `ProposedTrial.operator` accepts
both breakthrough (`SBO/GBO`) and decomposition (`LDR/GEN`) operators, proposed
trials may carry ranked-planning metadata (`rank`, `successCriterion`,
`predictedFailureMode`), and `StatusCorrection` is first-class storage/API/archive
state rather than prose hidden in `archiveExtras`.

## 2. Sequencing rationale

Order by **irreducibility and safety**, not entity count:

1. The 2-D claim state (DM-1) is the *modeling inversion* every later milestone
   depends on — verdicts, the evidence law, and the public 5-name views all read
   off it.
2. The two enforced invariants (DM-2) are FRAME's value proposition — "a `VRF`
   claim must have proof/computation evidence" and "the claim DAG is acyclic." They
   must land before the attack-history milestones pile data on an unguarded core.
3. Verdicts/clauses (DM-3) make confidence *computed*, not asserted.
4. Structural + method-side history (DM-4/DM-5) are the bulk by volume but add no
   new invariants — containers the earlier milestones give meaning to.
5. DM-7 (H(668) round-trip) is the acceptance test FRAME was *designed for*
   (vocab §10) — proof the model is complete, not merely large.

Each milestone is independently shippable, keeps the suite green, and preserves
the public 5-name lifecycle API for back-compat (it becomes a derived view, ADP-1).

## 3. Milestones

### DM-1 — Epistemic core: 2-D claim state + derived views
- **FRAME refs:** vocab §1; `QualityStatus`, `LifecyclePhase`, `FrameLifecycleLabel`, `ClaimState`, `frameLifecycleLabel()`, confidence-band derivation.
- **Deliverables:** add `quality_status` (8-val) + `lifecycle_phase` (4-val) to `claims`; implement `frameLifecycleLabel(quality, lifecycle)` and the per-claim `confidenceLevel` band as **derived** (computed at read or as generated columns), not stored truth; reachability check (vocab §1.2).
- **Migration / back-compat:** backfill `(quality, lifecycle)` from the current `lifecycle_status` (`proven→(VRF,ACT)`, `refuted→(RFT,SUP)`, `superseded→(*,SUP)`, `assumed→(CNJ,ACT)`, `asserted→(ASR,ACT)`). Keep the 5-name `lifecycleStatus` in CRUD + paper-bridge responses as a derived field.
- **Risk:** largest data migration; the inverse mapping is lossy (the old 1-D value under-determines the pair) — backfill picks the canonical pair and records that it was inferred.
- **Exit:** every existing claim round-trips; derived label == old stored label for the mapping; paper bridge still composes valid academic docs.

### DM-2 — The two enforced invariants (safety core)
- **FRAME refs:** vocab §C2, §C5, §2 (evidence); `EvidenceType`, `ClaimRelationship(Type)`, `assertClaimEvidenceConsistency`, `assertClaimDagAcyclic`.
- **Deliverables:** the `E:*` evidence vocabulary with strength ordering; **Verification Law** enforced at write (`VRF` ⇒ evidence ∈ {E:PRF,E:CMP,E:ENM,E:REF}; `RFT` ⇒ E:CTR; `DRV` ⇒ derivation); `claim_relationships` DAG (implies/depends_on/supports/contradicts/specializes/refines) with **acyclicity enforced** over implies/depends_on.
- **Note:** the *reasoning* layer (axis 1, Phase 2) already gates model output behind review; DM-2 adds the orthogonal guarantee that an authoritative claim's epistemic status is *consistent with its evidence*. Different invariant, same "no unverified authority" spirit.
- **Risk:** existing claims may violate the law on day one — audit and quarantine violators rather than hard-fail the migration.
- **Exit:** property tests reject a `VRF`-without-evidence claim and a cycle; existing data audited.

### DM-3 — Verdicts + clauses
- **FRAME refs:** vocab §3, §4, §9; `Clause`, `ClauseStatusUpdate`, `ProblemVerdict`, `NodeVerdict`, `frameConfidenceFromClauses()`.
- **Deliverables:** first-class `Clause`/`ClauseStatusUpdate`; problem-level numeric confidence = `N_sat/N_crit` (distinct from the per-claim band, vocab §4.3); `problemVerdict`/`nodeVerdict`; extend `Problem` toward the tuple `(Σ,φ,A,Ru,C,I,M,d_max)` + current verdict.
- **Exit:** `V:SOL` requires confidence 1.0 and no `CS:VIO`; verdict recomputes from clauses.

### DM-4 — Structural knowledge (A1–A5)
- **FRAME refs:** vocab §10 (A1–A5); `Obstruction`, `Construction`, `Reduction`, `FormalModel`, `progressMetric`; `deriveFrontier()`/`deriveDirectionFrontier()` (already in `frame-derive.ts` — wire them).
- **Deliverables:** the four structural entities + the computed frontier (never authored). An Obstruction *is* a claim (carries quality/evidence).
- **Exit:** frontier is derived from obstructions + trial outcomes + untried constructions (vocab §10 rule), not stored.

### DM-5 — Method-side attack history (B1–B5)
- **FRAME refs:** vocab §7, §10 (B1–B5); `Strategy`, `Step`, `Execution`, `Trial`, `ProposedTrial`, `GateRecord`, `StructuralScan`, FRAME `Session`, `ToolClass`, `Insight`, `Residue`.
- **Deliverables:** the forward plan (`ProposedTrial`) → executed `Trial` trace; clause/gate audit trails; the persisted structural scan; the FRAME `Session` container (formalizationLevel, Loop-4 `verdict`/`confidence`/`terminationReason`).
- **Migration note:** the existing studio `sessions` table is a *different* concept from FRAME `Session`; rename studio → `studio_sessions` and take `sessions` for FRAME (or namespace both).
- **Exit:** an attack run persists end-to-end with provenance namespacing (§C6).

### DM-6 — Monitor + source integrity
- **FRAME refs:** vocab §C1, §C6, §8; `WatchCondition`, `Observation`, `monitorWatches()` (in `frame-derive.ts`), `Work.peerReview`, `Fact.kind` (4-val).
- **Deliverables:** the living monitor (deterministic firing; verdict-moving effects require ≥E:REF/E:CMP); `Work.peerReview` ∈ {peer-reviewed, preprint, …} so a preprint is never treated as settled; collapse `Fact.kind` to the 4-value set (+ optional `epistemicCategory`).
- **Exit:** a heuristic rumor cannot flip a verdict at the monitor boundary.

### DM-7 — Acceptance: H(668) round-trip
- **FRAME refs:** vocab §10 ("so a real attack history (e.g. H(668)) round-trips without loss").
- **Deliverables:** ingest of the `s6-hadamard-668` studio export (`problem-studio-v3`) into the now-FRAME `frame_core`, with a round-trip test proving no loss — mirroring the academic-paper bridge in `src/application/papers`.
- **Exit:** the H(668) fixture ingests, the frontier/verdict derive correctly, and re-export matches. This is the definition of "the FRAME data model is complete."

## 4. ADP-1 — store the 2-D state, derive the public 5-name lifecycle

```markdown
# ADP-1: Claim state representation
- Status: proposed
- Date: 2026-06-04

## Context
FRAME defines claim state as the pair (qualityStatus, lifecyclePhase); the
five-name lifecycle and the confidence band are derived views (vocab §1.2/§1.3).
frame_core currently stores a single lifecycle_status + confidence_level as truth.
Quality attributes in tension: modifiability/correctness vs. migration cost and
API back-compat.

## Options considered
- A. Store 2-D, derive the 5-name + band. Pros: matches FRAME exactly; one source
     of truth; verdict/evidence law read off it. Cons: largest migration.
- B. Keep 1-D lifecycle, add quality as a side field. Pros: small migration.
     Cons: two competing truths; the derived-view guarantees break; not FRAME.
- C. Store both 2-D and the denormalized 5-name. Pros: fast reads. Cons: a
     denormalization that will drift; re-introduces the bug FRAME removed.

## Decision
A — store the 2-D pair; compute frameLifecycleLabel() and the confidence band on
read; keep the 5-name `lifecycleStatus` in API responses as a derived field for
back-compat (CRUD + paper bridge).

## Consequences
- Positive: single source of truth; FRAME-conformant; later milestones compose.
- Negative: a one-time claims migration with an inferred backfill.
- Neutral: the public API shape is preserved; only its provenance changes.

## Compliance / verification
A test asserts the derived label equals the pre-migration stored value for the
canonical mapping, and that quality/lifecycle are the only stored state.
```

## 5. Cross-cutting & risks

- **Leverage the dedup substrate.** FRAME's merge/provenance (§C6) assumes a
  hash + curated-semantic dedup engine with `provenance` tie-break — which
  `frame_core` already has (axis 1, Phases 0/1a). Extend it to the new entities;
  do not rebuild it.
- **Two derived-view layers must not collide.** The product's 5-name lifecycle
  (paper bridge, CRUD) becomes a *derived view* of the 2-D state (ADP-1). Keep
  the public shape stable so the already-shipped paper bridge and reasoning
  materialization paths keep working.
- **Three data shapes, one target.** `frame_core` (implementation),
  `academic-paper.ts` (an **export format**, not the target — keep the bridge),
  and `frame-schema.ts` (the target). Don't conflate the paper bridge with FRAME.
- **Magnitude (honest).** **XL**: ~50 entities and ~33 enums in the FRAME data
  model vs. ~15% coverage. Value is front-loaded — DM-1/DM-2 deliver the
  irreducible core and the safety invariants. No big-bang rewrite.

## 6. Out of scope for this plan (owned elsewhere)
- **The reasoning engine and RDF/SPARQL/SHACL layer are already shipped**
  (backend §7 Phases 1–2; [phase2-reasoning-layer-spec.md](../architecture/phase2-reasoning-layer-spec.md)).
  They are out of scope here because they are *done and owned by another spec*, not
  future. The P0 gaps in that spec (candidate idempotency, materialization
  OCC+history, behavioral tests) belong to it, not to the DM milestones.
- Renaming "Problem Studio" → "FRAME Substrate" (FRAME-prescribed, deferred).
- Frontend review surfaces.

### References — verify independently
- `static/refs/schemas/frame-schema.ts`, `frame-vocabulary.md`, `frame-derive.ts` (the FRAME data model, 2026-06-04).
- `src/generated/db/schema.ts` (the `frame_core` implementation).
- [product-definition-frame-backend.md](../product/product-definition-frame-backend.md) §7 (capability roadmap); [phase2-reasoning-layer-spec.md](../architecture/phase2-reasoning-layer-spec.md) (reasoning layer).
- ISO/IEC/IEEE 42010 (views/concerns); Nygard ADR format.
