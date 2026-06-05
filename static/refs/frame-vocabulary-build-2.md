---
title: "FRAME Vocabulary — the ubiquitous language"
date: 2026-06-04
disclaimer: |
  Nothing in this document should be taken for granted. Any term not backed
  by a real logical definition may be invalid. This is the single source of
  truth for FRAME terminology; the Method reference and the schema both
  reference it and must not redefine anything here.
status: accepted
---

# FRAME vocabulary

One term, one meaning. Where a code below was inherited from a predecessor
document (EPCL, TRAIL, BCP), the FRAME definition governs; the predecessor is
noted only for traceability.

## 1. Claim state (2D)

A claim's state is the pair `(quality, lifecycle)`. Both axes are stored. The
public five-name lifecycle and the confidence band are **derived views**, never
stored as the source of truth.

### 1.1 Quality axis — `qualityStatus`
Evidential strength, ordered `UNK ≺ OPN ≺ CNJ ≺ DRV ≺ ASR ≺ RCL ≺ VRF`; `RFT`
is a separate terminal.

| Code | Name | Meaning | Required field |
|---|---|---|---|
| `VRF` | Verified | Proved or mechanically checked | proof object / verification trace |
| `RCL` | Recalled | From a trusted external source, not re-checked | source citation |
| `ASR` | Asserted | Stated by input or an authority | asserter |
| `DRV` | Derived | Follows by rule from other claims | derivation chain |
| `CNJ` | Conjecture | Hypothesised with partial support | ≥1 heuristic/analogical datum |
| `UNK` | Unknown | No evidence either way (default) | — |
| `OPN` | Open | Recognised as requiring investigation | problem statement |
| `RFT` | Refuted | Disproved | counter-evidence |

### 1.2 Lifecycle axis — `lifecyclePhase`

| Code | Name | Meaning |
|---|---|---|
| `ACT` | Active | Current and under consideration |
| `CTD` | Contested | A contradicting claim exists; resolution pending |
| `SUP` | Superseded | Replaced by a stronger claim (terminal) |
| `VAC` | Vacuous | Preconditions unsatisfiable; trivially true (terminal) |

Reachability: `UNK` only `ACT`; `OPN` only `ACT`/`SUP`; `RFT` always `SUP`;
`VRF×CTD` is transient and may not cross a session boundary; all other
`(quality, lifecycle)` pairs are legal.

### 1.3 Derived public views
`frameLifecycleLabel(quality, lifecycle)` — the five product-facing names:

| Condition | Label |
|---|---|
| `quality = RFT` | `refuted` |
| `lifecycle = SUP` (and not RFT) | `superseded` |
| `quality = VRF` | `proven` |
| `quality = CNJ`, or claim used as a premise | `assumed` |
| otherwise (`ASR`/`DRV`/`RCL`/`UNK`/`OPN`, `ACT`/`CTD`) | `asserted` |

`confidenceLevel` (derived): `VRF→verified`, `RCL/ASR→high`, `DRV→moderate`,
`CNJ→low`, `UNK/OPN/RFT→speculative`. This band is a **per-claim display** only.
It is distinct from, and never overrides, the **problem-level numeric
confidence** (§4.3) that governs the verdict: a claim may read "verified" while
the problem confidence is below 1 because verdict-critical clauses are still
unchecked. The verdict itself has one authority — `Session.verdict` is the value
*as of that run*; `Problem.problemVerdict` is the *current* one (the latest
session's).

## 2. Evidence types — `evidenceType`
Strength of support attached to a claim or step. (EPCL `E:*`, with `CTR` and
`WIT` folded in from the KTree set; `MCK` maps to `CMP`.)

| Code | Type | Strength |
|---|---|---|
| `E:PRF` | Formal proof | strongest |
| `E:CMP` | Computation / mechanical check | strong |
| `E:ENM` | Exhaustive enumeration | strong |
| `E:REF` | Published reference (author, year, title) | medium-strong |
| `E:DRV` | Derivation from verified premises | medium |
| `E:WIT` | Constructive witness / example | medium |
| `E:RCL` | Recall from memory | weak |
| `E:HEU` | Heuristic / pattern | weak |
| `E:AUT` | Authority without proof | weak |
| `E:CTR` | Counter-evidence (supports `RFT`) | — |
| `E:NIL` | No evidence | none |

`VRF` requires strength ≥ medium. Text generation alone is `E:HEU` at most
(the Verification Law). `E:CMP`/`E:REF` require the actual tool call.

## 3. Verdicts (two scopes — do not conflate)

### 3.1 Problem / hypothesis verdict — `problemVerdict`
The Evaluate-phase determination for a whole problem.

| Code | Meaning |
|---|---|
| `V:SOL` | Solved — all verdict-critical clauses `CS:SAT` |
| `V:RUV` | Recalled-unverified — ≥1 verdict-critical clause unchecked |
| `V:IMP` | Impossible — proved by cited theorem (provenance required) |
| `V:ENC` | Exists, no construction — existence proof covers the parameters |
| `V:OPN` | Open in the field (references required) |
| `V:UNA` | Agent unable to determine (always valid) |

### 3.2 Reason-DAG node verdict — `nodeVerdict`
Per-node resolution inside an attempt: `PROVED`, `CONFIRMED`, `PLAUSIBLE`,
`IMPLAUSIBLE`, `REFUTED`, `UNDETERMINED`, `UNREACHABLE`. Roll-up: all
verdict-critical leaves `PROVED` ⇒ problem `V:SOL`.

## 4. Clauses

### 4.1 Types — `clauseType`
`CL:UNV` universal · `CL:EXT` existential · `CL:POST` postcondition ·
`CL:INV` invariant · `CL:PRE` precondition. **Verdict-critical:** `CL:UNV`,
`CL:EXT`, `CL:POST` (all must be `CS:SAT` for `V:SOL`).

### 4.2 Status — `clauseStatus`
`CS:SAT` satisfied · `CS:VIO` violated · `CS:UCK` unchecked · `CS:UPV` unprovable.

### 4.3 Confidence derivation
`confidence = N_sat / N_crit` over verdict-critical clauses, computed by
`frameConfidenceFromClauses()` over the first-class `Clause` set (§10). `V:SOL` requires
`1.0`. Any `CS:VIO` ⇒ `V:SOL` invalid.

## 5. Strategy types — `strategyType` (TRAIL `ST:*`)
`ST:CON` direct construction · `ST:RED` reduction · `ST:DEC` decomposition ·
`ST:SEA` search · `ST:PRB` probabilistic · `ST:ALG` algebraic ·
`ST:OBS` obstruction · `ST:BND` bound · `ST:ANA` analogy · `ST:DEL` delegation ·
`ST:VER` verification.

## 6. Operators (two distinct families — codes never overlap)

### 6.1 Breakthrough operators — `breakthroughOperator` (BCP)
Transform a layer of the problem system. Used by the structural scan (Method §3).

| Code | Name | Target layer |
|---|---|---|
| `SBO-1` | Frame inversion | Axioms |
| `SBO-2` | Ontology expansion | Ontology |
| `SBO-3` | Dimensional lift | Embedding space |
| `SBO-4` | Representation shift | Representation |
| `SBO-5` | Invariant discovery | Invariants |
| `SBO-6` | Constraint relaxation | Constraints |
| `SBO-7` | Meta-level escape | Meta-layer |
| `GBO-1` | Structural analogy transfer | search process |
| `GBO-2` | Aesthetic compression detection | search process |

### 6.2 Decomposition rules — `decompositionRule`
Logical sub-problem generation (formerly the colliding `SBO/GBO` of KTREE-SPEC
§8 — **renamed** to remove the collision).

| Code | Name |
|---|---|
| `LDR-1` | Domain partition |
| `LDR-2` | Conjunction split |
| `LDR-3` | Disjunction branch |
| `LDR-4` | Implication unpacking |
| `LDR-5` | Existential witness |
| `LDR-6` | Inductive structure |
| `LDR-7` | Constraint propagation |
| `GEN-1` | Auxiliary construction |
| `GEN-2` | Proof-structure analogy transfer |

## 7. Attempt vocabulary (TRAIL)

- **Outcome** `outcome`: `TO:SOL` solved · `TO:PAR` partial · `TO:FAL` failed · `TO:EXC` excluded · `TO:DEF` deferred · `TO:SUP` superseded.
- **Failure mode** `failureMode` (with **fault** ∈ Strategy/Execution/Neither/Unknown): `FM:SUN` strategy unsound · `FM:SIN` strategy incomplete · `FM:PRE` prerequisite false · `FM:EXE` execution error · `FM:EXI` execution incomplete · `FM:CPX` complexity barrier · `FM:KNG` knowledge gap · `FM:UND` undetermined.
- **Halt reason** `haltReason`: `HR:CMP CTR CPX DEP ERR INF ABN EXT`.
- **Frontier status** `frontierStatus`: `FR:UNT` untried · `FR:VIA` viable · `FR:PRM` promising · `FR:DED` dead · `FR:BLK` blocked · `FR:RTY` retry. (`FR:BLK` derives from `HR:DEP`/`FM:KNG`.)
- **Insight type** `insightType`: `IN:EXC CST RED BND STR TOL NEG BRG`.
- **Insight scope** `insightScope`: `IS:LOC FAM UNI TRN`.
- **Artifact type** `artifactType`: `AR:PSL CMP PRF COD RED DAT FRM`.
- **Novelty** `novelty`: `NV:NEW VAR RTY ISO`.

## 8. Fact kind — `Fact.kind`
`given` · `definitional` · `constraint` · `derived`. (The prior 8-value set
moves to an optional `epistemicCategory` field or is dropped.)

## 9. Problem tuple
`P = (Σ, φ, A, Ru, C, I, M, d_max)` — symbol vocabulary, goal formula, axioms,
inference **`Ru`les** (renamed from `R` to free the letter), constraints,
invariants, meta-layer, max depth. Representation is folded into `Σ` typing.

## 10. Structural, negative-result & method-side entities (A1–A5, B1–B5)

Added so a real attack history (e.g. H(668)) round-trips without loss.

- **Obstruction** (`OBST-*`) — a proven negative result. Fields: `kind` ∈ {Algebraic, NumberTheoretic, Combinatorial, Computational, Cohomological, Spectral}; `severity` ∈ {Blocking, Partial}; `blocks` (Construction ids). An obstruction *is* a claim — it carries `qualityStatus` (default `VRF`) and `evidenceType`. **Frontier rule:** `Blocking → FR:DED` on every construction it blocks; `Partial → FR:BLK`.
- **Construction** (`CONS-*`) — a reusable method template, not one attempt: `inputSpec`, `outputSpec`, `method`, `coverage` (the orders/region it covers), optional `operator` (the `SBO/GBO` it embodies), and `failureAt[]` (instance + reason + obstruction). A `Trial` references the construction it instantiates.
- **Reduction** (`RED-*`) — a directional problem→problem map: `from`, `to`, `direction` ∈ {Sufficient, Necessary, Equivalent}. `SBO-3/4/6` typically *produce* reductions.
- **ClaimRelationship** — the claim DAG edge: `type` ∈ {implies, depends_on, supports, contradicts, specializes, refines}. Restores acyclicity and candidate-integrity.
- **FormalModel** — opaque attachment for the deferred `[R]` layer (presheaf, spectral-sheaf, cohomology, galois-arithmetic, variance-collapse, solution-profile). Carries `status` ∈ {Proved, Framework, Speculative} → quality {`VRF`, `DRV`, `CNJ`}, plus a verification string. Content round-trips before the full categorical layer exists.
- **progressMetric** (on `Trial.execution`) — `label`, `value`, `direction` ∈ {minimize, maximize}, optional `target`, and `isExact`. `isExact=false` ⇒ the evidence is `E:CMP`-partial / `E:HEU`, not `E:ENM`/`E:PRF`.

**Frontier derivation (revised).** The frontier is computed from three inputs,
never authored: (a) obstructions (severity rule above), (b) trial outcomes
(`TO:PAR`+residue → `FR:PRM`; `TO:EXC` → `FR:DED`; `FM:EXE`/`FM:PRE` → `FR:RTY`),
and (c) constructions with no trial yet → `FR:UNT`.

### Method-side entities (B1–B5) — recording an attack, not just the knowledge

The Substrate side records what is *known*; these record how it is *attacked*.

- **ProposedTrial** (B1) — a forward, ranked plan item (vs. the executed `Trial`): `strategyType`, `operator`, `compositionPattern`, `targetClauses`, `prerequisites`, `plannedSteps`, `toolNeeds`, `expectedLeverage`, `risk`, `frontier`, `dependsOn`. A `Trial` that executes one carries `proposalId` (plan→run trace).
- **Clause** + **ClauseStatusUpdate** (B2) — clauses become first-class data: `type` (§4.1), `statement`, `status` (§4.2), `verdictCritical`. Confidence (§4.3) is now *computed* over them. A `ClauseStatusUpdate` is the audit event when a status moves (e.g. `CS:UCK → CS:SAT`), carrying the `toolRef` that moved it.
- **GateRecord** (B3) — the Verification Law as an audit trail: `gate` ∈ `GT-1..5`, `tool` ∈ **ToolClass** {`TL:CAS` CAS, `TL:FV` formal-verify, `TL:LIT` literature, `TL:SAT` SAT/SMT, `TL:STO` storage}, `query`, `result`, `producesEvidence`.
- **StructuralScan** (B4) — the BCP operator scan, persisted: `sTuple` (the system layers `S:O/A/R/C/I/M` with an epistemic status each), `operatorAssessments` (per `SBO/GBO`: diagnostics, `affirmativeCount`, `rank` ∈ {HIGH, MEDIUM, LOW}), and `rankedCandidates` (the ranked attack directions, with `primaryOperator`, `supportingOperators`, and a `compositionPattern` ∈ `CP-1..6`).
- **Session** (B5) — one attack run: `formalizationLevel` ∈ `FL-0..4`, `toolsAvailable`/`toolsUnavailable`, `resourceLimits`, and the Loop-4 outputs (`verdict`, `confidence`, `changeCondition`, `terminationReason` ∈ `TM-1..6`). Boundary facts carry a `kind` ∈ {KNOWN, OPEN, MISCONCEPTION, THEOREM} when mapped to claims/facts.

### Roots & enforced invariants (C1, C2, C5, C6)

- **Problem** and **Agent** are the typed roots every `*Id` points at; the Problem holds the current verdict.
- **Work** is the typed citation root (every `workId` resolves to one). Its `peerReview` ∈ {peer-reviewed, preprint, unpublished, database, synthesis} keeps the Verification Law honest across sources — a preprint result (e.g. an arXiv counterexample) is never treated as settled. A **Fact** may carry `provisional: true` when it is reported but not yet peer-confirmed.
- **WatchCondition** + **Observation** are the living monitor. A WatchCondition is a standing trigger (`watching` an observable, `triggerKind`, `effect` ∈ {solves-problem, unblocks/excludes/advances, confirms/refutes-fact}, `affects` a direction/claim/fact, `status` ∈ {pending, triggered, dismissed}). An Observation names the `watchId` it satisfies and its `evidenceType`; firing is deterministic. `monitorWatches` emits the frontier/verdict/fact deltas — and a verdict-moving effect needs ≥ E:REF/E:CMP evidence (the Verification Law at the monitor boundary), so a heuristic rumor never flips a verdict.
- **StatusCorrection** is a structured frontier patch (split a direction, retire a stale label): `oldStatus`/`newStatus` (or `oldLabel`/`newLabel`) + `reason`, referenced by id in a frontier entry's basis so corrections are auditable, not buried in prose. A **ProposedTrial** may carry a `rank` (position in a ranked attack queue), a `successCriterion` (its acceptance test), and a `predictedFailureMode` (the failure the plan would hit). Its `operator` may be a breakthrough (`SBO`/`GBO`) **or** a decomposition (`LDR`/`GEN`) operator, so a decomposition-strategy plan (e.g. an inductive lift) can name its own operator. Evidence tier **E:COD** marks a code/implementation artifact, distinct from E:CMP (a computed result). A second agent's forward queue ingests as ProposedTrials + StatusCorrections; the executed-trial log and the verdict are never touched, since proposing is not executing.
- **Verification Law, enforced (C2):** `assertClaimEvidenceConsistency` rejects a `VRF` claim without evidence in {`E:PRF`, `E:CMP`, `E:ENM`, `E:REF`}, an `RFT` without `E:CTR`, or a `DRV` without a derivation. A cited result is `RCL` (recalled), not `VRF`; only in-session proof/computation reaches `VRF`.
- **Acyclic claim DAG (C5):** `assertClaimDagAcyclic` forbids cycles over `implies`/`depends_on`.
- **Provenance & merge (C6):** every `Trial` carries `provenance` (its source file/session) and source-namespaced ids; session-scoped records (`GateRecord`, `ClauseStatusUpdate`) are namespaced by session. Merging two sources into one problem relies on the Substrate dedup engine (hash + curated-semantic) over content, with `provenance` as the tie-break — so the same trial appearing in two artifacts collapses rather than duplicates.

## 11. Provenance traceability

| FRAME concept | Inherited from | Change on adoption |
|---|---|---|
| quality axis, evidence, verdicts, clauses, confidence-derivation | EPCL | evidence gained `E:WIT`/`E:CTR`; verdicts split into two scopes |
| strategy/outcome/failure/frontier/insight/residue | TRAIL | adopted as-is |
| breakthrough operators `SBO/GBO` | BCP | adopted as-is |
| decomposition rules | KTREE-SPEC §8 | **renamed** `SBO/GBO` → `LDR/GEN` |
| 2D claim state | KTREE-SPEC §2.5 | FRAME-5 + `confidenceLevel` made derived views |
| `Fact.kind` | KTree IEEE Def. 9 | live 8-value set replaced by the 4-value set |
| problem tuple | KTREE-SPEC §8.1 | inference rules `R` → `Ru` |
| Obstruction, Construction, Reduction, ClaimRelationship, FormalModel, progressMetric | — (gaps surfaced by the H(668) instance) | added A1–A5: obstructions/constructions/reductions made first-class; claim DAG restored; `[R]` layer un-deferred as an opaque attachment |
| ProposedTrial, Clause/ClauseStatusUpdate, GateRecord, StructuralScan, Session, ToolClass | SPARC v0.1.0 (gaps surfaced by the attack-session instance) | added B1–B5: the forward plan, clause/gate audit trails, the persisted scan, and the session container — FRAME now records attacks, not only knowledge |
