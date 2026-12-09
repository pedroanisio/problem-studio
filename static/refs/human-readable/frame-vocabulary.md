---
title: "FRAME Vocabulary — the ubiquitous language"
date: 2026-06-06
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
is a separate terminal. That order is inherited from EPCL and kept as
provenance. It is **not** the confidence order: only `VRF` and `DRV` are admitted
through an evidence gate, while `ASR` and `RCL` are admitted with no evidence the
gate checks. The confidence band (§1.3) and clause backing (§4.2) rank them
below `DRV` (ADR-0035).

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

**Transitions (enforced, ADR-0003).** Beyond state legality, the write path
applies the explicit transition relation (`claimTransitionErrors`): `VRF` exits
only via refutation (`RFT`, which the evidence law ties to `E:CTR`) or
supersession (phase → `SUP`); `RFT` never changes status again — its correction
is a **new claim** (append-only semantics); every other status is an open node
pending a stronger spec. The live matrix is served by `GET /frame/vocabulary`
(`transitions.claim_quality_status`), read from the same constant the API
enforces. The `VRF×CTD` session-boundary rule is enforced at the API: a
FrameSession that records a `verdict` or `terminationReason` (close) is
rejected (422) while any claim of its problem is transient.

### 1.3 Derived public views
`frameLifecycleLabel(quality, lifecycle)` — the five product-facing names:

| Condition | Label |
|---|---|
| `quality = RFT` | `refuted` |
| `lifecycle = SUP` (and not RFT) | `superseded` |
| `quality = VRF` | `proven` |
| `quality = CNJ`, or claim used as a premise | `assumed` |
| otherwise (`ASR`/`DRV`/`RCL`/`UNK`/`OPN`, `ACT`/`CTD`) | `asserted` |

`confidenceLevel` (derived): `VRF→verified`, `DRV→moderate`,
`RCL/ASR/CNJ→low`, `UNK/OPN/RFT→speculative`. No quality status maps to `high`,
because none records what would earn it (ADR-0035). This band is a **per-claim display** only.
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
| `E:AUT` | Authority without proof (strength tier `cited`) | weak |
| `E:CTR` | Counter-evidence (supports `RFT`) | — |
| `E:NIL` | No evidence | none |

`VRF` requires strength ≥ medium. Text generation alone is `E:HEU` at most
(the Verification Law). `E:CMP`/`E:REF` require the actual tool call.

### 2.1 Resolvable citations — `Quotation.sourceLocator` (ADR-0005)

A quotation may carry a structured pointer into a source system:
`{system: "doc-ray", documentId, ordinalStart, ordinalEnd}` (a sentence slice,
per doc-ray's citation handles) or `{system: "scrapper", captureId}` (a stored
web capture). `POST /quotations/{id}/resolve` fetches the cited span through
the `DOC_RAY_URL`/`SCRAPPER_URL` hooks and records the outcome: the quotation
is stamped (`resolvedAt`/`resolvedMatch`/`resolvedDigest` — server-set, never
writable) and a `GT-4` GateRecord (`TL:STO`, produces `E:REF`) carries the
query and the honest match/mismatch result. This is the tool call behind an
`E:REF` tag for stored sources. **Quote fidelity ≠ claim truth**: resolution
proves the source says the quoted words, not that the supported claim holds.

## 3. Verdicts (two scopes — do not conflate)

### 3.1 Problem / hypothesis verdict — `problemVerdict`
The Evaluate-phase determination for a whole problem.

| Code | Meaning |
|---|---|
| `V:SOL` | Solved — all verdict-critical clauses `CS:SAT`, each backed by an established claim, and a `GT-3` record naming a trial whose canary battery passes in both directions |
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

A verdict-critical `CS:SAT` is read through the claim its `claimId` names. It
counts only while that claim is `VRF` or `DRV`, in phase `ACT`, not quarantined,
and not refuted or superseded. Otherwise it counts as `CS:UCK`, and the problem's
`verdictBasis` says how many were discounted. A write that would store an
unbacked verdict-critical `CS:SAT` is refused (`clause-satisfaction-unbacked`,
ADR-0035).

### 4.3 Confidence derivation
`confidence = N_sat / N_crit` over verdict-critical clauses, computed by
`frameConfidenceFromClauses()` over the first-class `Clause` set (§10), after
the claim binding of §4.2. `V:SOL` requires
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

### 6.3 BCP classification of attacks — `breakthroughClassification` (BCP-VOCAB v1.0)

A **retrospective** layer over §6.1: the operators say *what move is available*; a
classification says *which structural move an executed attack (`Trial`) actually
embodied, and whether that attack cleared the paradigm-breakthrough bar*. It answers
a different question from the forward `StructuralScan` (§10 B4) — "what caused this
breakthrough", not "what should we try" — and **reuses** the §6.1 operators, the
system layers (§9 / `SLayer`), the scan's `Diagnostic` tests, and
`Rank`/`compositionPattern` rather than redefining them (BCP-VOCAB design principle:
one term, one meaning). Every assignment is **defeasible** — it carries an epistemic
status and is open to reclassification, which the changelog records rather than edits
(AX-B7); a classification is a judgment, not a theorem (AX-B1: classification ≠
explanation).

**Classification label** `classificationLabel` — the role an operator plays:

| Code | Meaning |
|---|---|
| `CL:PRI` | Primary — the single load-bearing structural operator (exactly one; must be an `SBO`) |
| `CL:SEC` | Secondary — a layer additionally transformed (optional, repeatable) |
| `CL:GEN` | Generative source — a `GBO` that guided the discoverer to the move; **never** primary |
| `CL:UNC` | Unclassified — assignment not yet attempted |
| `CL:DIS` | Disputed — ≥2 plausible primaries, no principled resolution (always valid; mirrors `V:UNA`) |

**Assignment status** `assignmentStatus` — confidence in an assignment, reusing the
EPCL quality codes (§1.1); only `DISPUTED` is net-new:

| Code | Meaning |
|---|---|
| `VRF` | All 3 diagnostic tests affirmative **and** supported by primary literature |
| `DRV` | Follows from verified analysis of the attack's structure |
| `CNJ` | Plausible; < 2 diagnostics conclusively affirmative (must list the alternative reading) |
| `DISPUTED` | Multiple valid readings coexist without principled resolution |

**Minimal breakthrough condition** `mbcCheck` — all four must hold or the attack is
**not** a paradigm breakthrough (a successful-but-incremental attack is the norm, not
a defect):

| Code | Condition |
|---|---|
| `MBC-1` | A structural layer of the system was transformed |
| `MBC-2` | Global complexity reduced / hidden simplicity revealed |
| `MBC-3` | The approach to a *class* of problems changed, not one result |
| `MBC-4` | Not reducible to incremental optimization within the existing frame |

**Negative-qualification** `nqCode` — *why* a successful attack fails the MBC bar
(required iff `mbcCheck` is not all-true; the attack's `Trial.outcome` may still be
`TO:SOL`):

| Code | Meaning | Fails |
|---|---|---|
| `NQ:WFR` | Operates entirely within the existing system; no layer transformed | MBC-1 |
| `NQ:CNF` | Empirically confirms existing theory; no structural change | MBC-1, MBC-3 |
| `NQ:ENG` | Practical impact, no transformation of the system | MBC-1, MBC-4 |
| `NQ:REF` | Refines a known result (tighter bound, faster algorithm), same approach | MBC-4 |

**Enforced gating rules** (the operational core; `breakthroughClassificationErrors`):
a primary, when present, must be an `SBO` not a `GBO` (AX-B5 / AP-B3); a **qualifying**
breakthrough (`mbcCheck` all-true) must name exactly one primary `SBO` (GO-4 — a
`GBO`-only classification is incomplete), whereas a **non-qualifying** attack (a
negative example — no layer transformed) carries no primary and no `classificationLabel`,
only its `nqCode`; every generative entry must be a `GBO` (CL-6); `mbcCheck` all-true
⇔ `qualifies` ∧ no `nqCode`, else a `nqCode` is **required** (AP-B4); a `CNJ` primary
must list ≥1 disputed alternative (CL-4); a `GBO-2` generative entry may not be `VRF`
(GO-3 / AP-B9 — aesthetic selection is the least formally grounded operator).

**Descriptive (non-enforced) families** — documented for classification practice,
**not** wire-validated: axioms `AX-B1..B7`, breakthrough phases `PH-1..5`
(ambiguity-tolerance → GBO-activation → SBO-application → global-coherence →
formalization; only `PH-3` is mandatory), meta-cognitive characteristics `MC-1..4`,
independence terms `IND:CBS/APX/CMP`, and anti-patterns `AP-B1..B10`. These stay prose
because they characterize cognition or guide judgment rather than gate a write.
Source: BCP-VOCAB v1.0.0 (companion to BCP v1.2; compatible with EPCL v1.1.0, TRAIL v0.1.0).

## 7. Attempt vocabulary (TRAIL)

- **Outcome** `outcome`: `TO:SOL` solved · `TO:PAR` partial · `TO:FAL` failed · `TO:EXC` excluded · `TO:DEF` deferred · `TO:SUP` superseded.
- **Failure mode** `failureMode` (with **fault** ∈ Strategy/Execution/Neither/Unknown): `FM:SUN` strategy unsound · `FM:SIN` strategy incomplete · `FM:PRE` prerequisite false · `FM:EXE` execution error · `FM:EXI` execution incomplete · `FM:CPX` complexity barrier · `FM:KNG` knowledge gap · `FM:UND` undetermined.
- **Halt reason** `haltReason`: `HR:CMP CTR CPX DEP ERR INF ABN EXT`.
- **Frontier status** `frontierStatus`: `FR:UNT` untried · `FR:VIA` viable · `FR:PRM` promising · `FR:DED` dead · `FR:BLK` blocked · `FR:RTY` retry · `FR:SOL` solved — the terminal status of a direction a trial has discharged. (`FR:BLK` derives from `HR:DEP`/`FM:KNG`. `FR:SOL` is FRAME's extension to the frozen TRAIL value set, kept last so the enum's ordinal order stays stable for existing rows.)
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
  **`depends_on` is justification** (ADR-0012 derives an implicit justification
  set from exactly these edges when a claim has no explicit ones), so a
  `depends_on` write passes the same **premise gates** as a justification-set
  write (ADR-0017): its `toClaimId` must not be quarantined, and — when the
  write declares a transient `frameSessionId` — must be `accepted` in that
  session. The other edge types carry no justification and are ungated;
  `contradicts` in particular must stay open, because recording a contradiction
  is how a quarantine gets resolved.

### The premise gates (ADR-0017)

Two rules guard every path by which a claim BECOMES a premise. They differ in
whether the acting session matters:

| gate | session-relative? | refuses when |
|---|:--:|---|
| **quarantine** (`VISION:contradiction`) | **no** | the premise is party to an unresolved `contradicts` edge. A quarantine is a property of the *claim*; omitting `frameSessionId` from the request does not lift it. |
| **disposition** (`VISION:methodic-doubt`) | **yes** | the write declares `frameSessionId` and the premise is not `accepted` there. A write that declares no session is ungated — the rule is session-relative by definition (ADR-0013). |

Both gates run on **justification-set writes** and on **`depends_on`
claim-relationship writes**, on create and on update — including a PATCH that
turns another edge type into `depends_on`, or repoints an existing one.
- **FormalModel** — opaque attachment for the deferred `[R]` layer (presheaf, spectral-sheaf, cohomology, galois-arithmetic, variance-collapse, solution-profile). Carries `status` ∈ {Proved, Framework, Speculative} → quality {`VRF`, `DRV`, `CNJ`}, plus a verification string. Content round-trips before the full categorical layer exists.
- **progressMetrics** (on `Trial.execution`; plural since ADR-0004) — an array of `label`, `value`, optional `unit`, optional `direction` ∈ {minimize, maximize} (absent ⇒ pure measurement), optional `target`, `isExact`, and optional `interval` (`lo`, `hi`, `confidence` ∈ [0,1]) for replicated stochastic measurements. `isExact=false` ⇒ the evidence is `E:CMP`-partial / `E:HEU`, not `E:ENM`/`E:PRF`; an interval never makes a value exact.
- **TrialArtifact** (ADR-0004) — a first-class artifact row on a trial, converging TRAIL §9.2 (`artifactType` `AR:*`, `artifactLocation`, `artifactVerified`) with the RE-CRT 6.2 receipt discipline: inline `content` **or** external `bundlePath`, plus `manifestRoot` (Merkle root over file contents) and `bundleDigest`. Integrity gate: `verified` ⇒ `manifestRoot` ∨ (`content` ∧ `bundleDigest`). A receipt certifies integrity and completeness, not correctness.

**Frontier derivation (revised).** The frontier is computed from three inputs,
never authored: (a) obstructions (severity rule above), (b) trial outcomes
(`TO:PAR`+residue → `FR:PRM`; `TO:EXC` → `FR:DED`; `FM:EXE`/`FM:PRE` → `FR:RTY`),
and (c) constructions with no trial yet → `FR:UNT`.

### Method-side entities (B1–B5) — recording an attack, not just the knowledge

The Substrate side records what is *known*; these record how it is *attacked*.

- **ProposedTrial** (B1) — a forward, ranked plan item (vs. the executed `Trial`): `strategyType`, `operator`, `compositionPattern`, `targetClauses`, `prerequisites`, `plannedSteps`, `toolNeeds`, `expectedLeverage`, `risk`, `frontier`, `dependsOn`. A `Trial` that executes one carries `proposalId` (plan→run trace).
- **Clause** + **ClauseStatusUpdate** (B2) — clauses become first-class data: `type` (§4.1), `statement`, `status` (§4.2), `verdictCritical`. Confidence (§4.3) is now *computed* over them. A `ClauseStatusUpdate` is the audit event when a status moves (e.g. `CS:UCK → CS:SAT`), carrying the `toolRef` that moved it.
- **GateRecord** (B3) — the Verification Law as an audit trail: `gate` ∈ `GT-1..5`, `tool` ∈ **ToolClass** {`TL:CAS` CAS, `TL:FV` formal-verify, `TL:LIT` literature, `TL:SAT` SAT/SMT, `TL:STO` storage}, `query`, `result`, `producesEvidence`, and an optional `trialId` — the ontology's `Trial → hasGateRecord` edge — linking the gate to the execution record it guarded (nullable, since gates fire before the Trial row exists).
  - **`gate` and `tool` are orthogonal axes — not a mapping of one onto the other.** `gate` names *which protocol checkpoint* the verification fires at; `tool` names *which instrument* produced the evidence. (Evidence: the H(668) consolidated instance records both `GT-1` **and** `GT-4` via the **same** `TL:LIT` tool — surveying the literature frontier vs. verifying specific claims against it. Same tool, different gate.) The 5-value gate set and 5-value ToolClass set are equinumerous **by coincidence**; there is no bijection — e.g. the computation gate `GT-2` fires via `TL:CAS` *or* `TL:SAT`. Never derive `gate` from `tool`.
  - **Gate-code meanings** (`GT-1` literature · `GT-2` computation · `GT-3` verification · `GT-4` reference · `GT-5` persistence). `GT-1`/`GT-2`/`GT-4` are corroborated by real `GateRecord`s in `frame-hadamard-consolidated.json` (`GT-1`→`TL:LIT`/`E:REF` frontier survey; `GT-2`→`TL:CAS`/`E:CMP`; `GT-4`→`TL:LIT`/`E:REF` claim-verification). `GT-5` (record/store on completion) follows the FRAME method spec §3.1 and is not exercised by current fixtures. **`GT-3` before `V:SOL` is ENFORCED:** the verdict machinery (clause-driven recompute, direct `PATCH`, and watch effects alike) refuses `V:SOL` unless a `GT-3` GateRecord of the problem names a `trialId` of that problem whose canary battery passes in both directions (ADR-0035). A `GT-3` with no trial, such as those the sweep writes for its demotions, is a valid record but does not count. Full clause satisfaction without such a gate derives `V:RUV` with the missing gate named in `verdictBasis`. Firing order (method spec §3.1): `GT-1`/`GT-4` before asserting prior results; `GT-2` before any `E:CMP`; `GT-4` before any `E:REF`; `GT-3` before `V:SOL` (enforced); `GT-5` on completion.
  - **Plan layer vs. record layer.** `attackPlan.plannedGates` carry *descriptive* ids (`gate:GT-LIT-001`, `gate:GT-CMP-001`, `gate:GT-SAT-001`, `gate:GT-FV-001`) — these are plan annotations, **not** `GateRecord` rows, and the label is **not** the `gate` enum value. Materializing a planned gate into a `GateRecord` splits the label into `(gate, tool)`, keeping the descriptive label in the record `id`: `GT-LIT`→(`GT-1`,`TL:LIT`), `GT-CMP`→(`GT-2`,`TL:CAS`), `GT-SAT`→(`GT-2`,`TL:SAT`), `GT-FV`→(`GT-3`,`TL:FV`). (`GT-CMP` and `GT-SAT` are both the computation gate `GT-2`, differing only in `tool`.)
- **StructuralScan** (B4) — the BCP operator scan, persisted: `sTuple` (the system layers `S:O/A/R/C/I/M` with an epistemic status each), `operatorAssessments` (per `SBO/GBO`: diagnostics, `affirmativeCount`, `rank` ∈ {HIGH, MEDIUM, LOW}), and `rankedCandidates` (the ranked attack directions, with `primaryOperator`, `supportingOperators`, and a `compositionPattern` ∈ `CP-1..6`).
- **Session** (B5) — one attack run: `formalizationLevel` ∈ `FL-0..4`, `toolsAvailable`/`toolsUnavailable`, `resourceLimits`, and the Loop-4 outputs (`verdict`, `confidence`, `changeCondition`, `terminationReason` ∈ `TM-1..6`). Boundary facts carry a `kind` ∈ {KNOWN, OPEN, MISCONCEPTION, THEOREM} when mapped to claims/facts.
- **BreakthroughClassification** (B6, BCP-VOCAB) — classifies an executed attack (`trialId` → the `Trial`; optional `constructionId`) by the structural move it embodied: a `primary` (`CL:PRI` — one `SBO`, its `targetLayer` ∈ `SLayer`, `diagnostics`, `assignmentStatus`), optional `secondary[]` (`CL:SEC`) and `generative[]` (`CL:GEN` — `GBO` only), an `mbcCheck` (`MBC-1..4`) with a derived `qualifies`, an optional `nqCode` when the attack fails the bar, a `disputed` flag with `disputedAlternatives[]`, a reclassification `changelog`, and a `ref` (primary source). Distinct from `StructuralScan` (B4): the scan ranks *candidate* directions forward; this classifies the *outcome* of an attack. See §6.3.

### Roots & enforced invariants (C1, C2, C5, C6, C7)

- **Problem** and **Agent** are the typed roots every `*Id` points at; the Problem holds the current verdict.
- **Work** is the typed citation root (every `workId` resolves to one). Its `peerReview` ∈ {peer-reviewed, preprint, unpublished, database, synthesis} keeps the Verification Law honest across sources — a preprint result (e.g. an arXiv counterexample) is never treated as settled. A **Fact** may carry `provisional: true` when it is reported but not yet peer-confirmed.
- **WatchCondition** + **Observation** are the living monitor. A WatchCondition is a standing trigger (`watching` an observable, `triggerKind`, `effect` ∈ {solves-problem, unblocks/excludes/advances, confirms/refutes-fact}, `affects` a direction/claim/fact, `status` ∈ {pending, triggered, dismissed}). An Observation names the `watchId` it satisfies and its `evidenceType`; firing is deterministic — and **wired**: `POST /observations` fires the watch atomically with the insert (unless the watch is `dismissed`): the watch flips to `triggered` (recording `evidenceTypeWhenTriggered`), `monitorWatches`' frontier/fact deltas are applied to the affected `directions`/`facts`, a verdict-moving effect goes through the problem-verdict law (a rejection is recorded in the response's `firing.rejected`, never silently applied or dropped), and a `WatchTriggered` outbox event captures the applied/rejected outcome. A verdict-moving effect needs ≥ E:REF/E:CMP evidence (the Verification Law at the monitor boundary), so a heuristic rumor never flips a verdict.
- **StatusCorrection** is a structured frontier patch (split a direction, retire a stale label): `oldStatus`/`newStatus` (or `oldLabel`/`newLabel`) + `reason`, referenced by id in a frontier entry's basis so corrections are auditable, not buried in prose. A **ProposedTrial** may carry a `rank` (position in a ranked attack queue), a `successCriterion` (its acceptance test), and a `predictedFailureMode` (the failure the plan would hit). Its `operator` may be a breakthrough (`SBO`/`GBO`) **or** a decomposition (`LDR`/`GEN`) operator, so a decomposition-strategy plan (e.g. an inductive lift) can name its own operator. Evidence tier **E:COD** marks a code/implementation artifact, distinct from E:CMP (a computed result). A second agent's forward queue ingests as ProposedTrials + StatusCorrections; the executed-trial log and the verdict are never touched, since proposing is not executing.
- **Verification Law, enforced (C2):** `assertClaimEvidenceConsistency` rejects a `VRF` claim without evidence in {`E:PRF`, `E:CMP`, `E:ENM`, `E:REF`}, an `RFT` without `E:CTR`, or a `DRV` without a derivation. A cited result is `RCL` (recalled), not `VRF`; only in-session proof/computation reaches `VRF`. **Verification-record clause:** evidence proves a claim *can* be verified; `assertClaimVerificationConsistency` additionally requires ≥1 **Verification** row with `result=true` before `VRF` is accepted — someone must have actually *run* the verification and recorded it (`Evidence → Verification → VRF`, never `Evidence → Fact`).
- **Acyclic claim DAG (C5):** `assertClaimDagAcyclic` forbids cycles over `implies`/`depends_on`.
- **Provenance & merge (C6):** every `Trial` carries `provenance` (its source file/session) and source-namespaced ids; session-scoped records (`GateRecord`, `ClauseStatusUpdate`) are namespaced by session. Merging two sources into one problem relies on the Substrate dedup engine (hash + curated-semantic) over content, with `provenance` as the tie-break — so the same trial appearing in two artifacts collapses rather than duplicates.
- **Agent-actionable errors, enforced (C7):** every rejected write returns one **Error** envelope (§12), carrying an `ER:*` `code` and a machine-readable `remediation` — never prose alone. PALS's Law at the write boundary: an *untrusted producer* (a human or an LLM) must be told **what to fix, in machine terms**, so it can self-correct deterministically. An error that an agent can only act on by parsing `detail` is a contract defect, not a message.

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
| BreakthroughClassification (B6); `classificationLabel` (`CL:*`), `assignmentStatus`, `mbcCheck` (`MBC-1..4`), `nqCode` (`NQ:*`) | BCP-VOCAB v1.0.0 (companion to BCP v1.2) | added B6 — the BCP operators (§6.1) gain a retrospective classification of attacks: which `SBO` was load-bearing and whether the attack cleared the minimal breakthrough condition. Operational-core codes are wire-enforced; axioms/phases/MC/IND/anti-patterns are documented only (§6.3) |
| Error envelope `ER:*` (C7) | — (gap surfaced by the unified-fixture load: opaque `500`s and silently dangling references) | added C7 — a machine-actionable failure contract so an untrusted producer (human or LLM) self-corrects without parsing prose |

## 12. Errors — the agent-actionable failure envelope (`ER:*`, C7)

> Status: **accepted**. The code registry, serializer, OpenAPI projection, and
> vocabulary table are kept in sync by drift tests.
> Motivation: the unified-fixture load returned opaque `500 internal_error` for
> broken foreign keys and **silently accepted** dangling soft references — an
> agent could neither detect nor repair the failure. C7 makes every rejection a
> contract an agent can act on.

Every rejected write returns exactly one **Error** envelope:
`application/problem+json` (RFC 9457) **plus FRAME extensions**. It exists so an
**AI producer recovers deterministically** — it branches on `code` and executes
`remediation`, and **never parses `detail` for control flow**. `detail`/`title`
are for the human reviewer; `code` + `law` + `remediation` are the machine contract.

**Envelope fields.**
- `type`, `title`, `status`, `detail`, `instance` — RFC 9457 base. `instance` is
  the request/trace id (for the human and for log correlation).
- `code` ∈ `ER:*` — the **stable machine class** (table below). The *only* field
  an agent branches on. Stable across wording changes.
- `retryable` — boolean: may the *same* request succeed later unchanged?
- `retryAfter` — seconds; present for `ER:RATE` and other backoff classes.
- `law` — the FRAME invariant violated, so the agent knows **which rule** it
  broke, not just that one broke. Vocabulary:

  | `law` | meaning |
  |---|---|
  | `C2` | Verification Law — evidence/verification required for the target status |
  | `C5` | acyclic claim DAG, and acyclic justification sets |
  | `reference-policy:STRICT` | a soft reference did not resolve |
  | `ADR-0003:claim-state-legality` | the (qualityStatus × lifecyclePhase) pair, and the fields derived from it |
  | `ADR-0003:claim-transition-matrix` | the explicit transition relation T:(State, Event) → State′ |
  | `ADR-0003:transition-provenance` | a transition must name the agent that made it |
  | `ADR-0008:grounded-obstruction-triage` | obstruction triage and bipartite defeat |
  | `ADR-0011:falsifier-admission` | a falsifier that restates its claim is vacuous |
  | `ADR-0011:evidence-strength` | strength tiers; `measured` must bind its environment |
  | `ADR-0011:evidence-lifecycle` | `valid → voided` is one-way and requires a note |
  | `VISION:contradiction` | conflict quarantine — resolve before use |
  | `VISION:methodic-doubt` | use forces disposition — an unreviewed claim is not a premise |
  | `VISION:merge` | merge semantics |
  | `FRAME:problem-verdict` | the problem-verdict law |
  | `FRAME:session-boundary` | session-boundary stability |

  `law` is `null` only where no named invariant governs the rejection (a plain
  schema failure, an auth denial).
- `violations[]` — one per offending field: `path` (JSON Pointer into the body),
  `value` (the offending value), `rule` (the constraint/law name), `expected`
  (the allowed set / format / **target resource** for references), `allowed[]`
  (the legal target values when the rule defines a closed set — an **empty array
  means the current state is terminal**), and for references `policy` ∈
  {`STRICT`, `ADVISORY`}.

  `rule` is a **stable identifier**, never prose: `claim-transition-matrix`,
  `claim-dag-acyclic`, `falsifier-admission`, `use-forces-disposition`,
  `evidence-void-terminal`, `min-strength-not-met`, `reference-exists`, … Branch
  on `rule`; read `expected` only to show a human.
- `remediation` — a **discriminated next-step** keyed by `action` (rightmost
  column). The agent performs it, then retries iff `retryable` (or once the
  precondition the action names — e.g. "referent now exists" — holds).

**`ER:*` taxonomy.** (`code` · wire class · HTTP · `retryable` · `remediation.action` → agent behaviour)

| `code` | wire class | HTTP | retry | `remediation.action` → what the agent does |
|---|---|---|:--:|---|
| `ER:VAL` | `validation_failed` | 422 | no | `correct_field` — set each `violations[].path` to `expected`; resubmit |
| `ER:REF` | `reference_not_found` | 422 | no\* | `create_referent` — create the entity in `violations[].expected` (resource) whose key is `violations[].value`, **then** retry (\*becomes retryable once it exists) |
| `ER:NFD` | `not_found` | 404 | no | `create_or_fix_id` — the addressed resource is absent. `remediation.resource`/`.id` and `violations[0].path` say **which** one, so a route carrying several ids is unambiguous. An unrouted path returns `abandon` instead: there is no resource to create. |
| `ER:VER` | `version_conflict` | 409 | yes | `reread_retry` — GET current, reapply onto the new `version`, resubmit |
| `ER:DUP` | `duplicate_resource` | 409 | no | `use_existing` — a dedup-equal row exists (`remediation.id`); adopt it, do **not** recreate |
| `ER:IDM` | `idempotency_conflict` | 409 | no | `new_idempotency_key` — same key, different body; mint a fresh key or reconcile the body |
| `ER:PRE` | `precondition_failed` | 412 | no | `reread_retry` — refetch, re-send with the current precondition |
| `ER:STATE` | `invalid_state_transition` | 409 | no | `legal_transition` — read current state; choose one of `remediation.allowed[]` |
| `ER:RATE` | `rate_limited` | 429 | yes | `wait_retry` — sleep `retryAfter` s; resubmit |
| `ER:LSE` | `lease_held` | 409 | yes | `wait_retry` — another session holds an ADVISORY lease on this subject; `retryAfter` is the seconds until it expires and `violations[0].expected` names the holder. Wait, work elsewhere, or ask. The subject stays writable: this refuses the duplicate claim of WORK, never the write (ADR-0023). |
| `ER:AUTH` | `unauthorized` | 401 | no | `reauthenticate` — refresh/correct credentials |
| `ER:FBD` | `forbidden` | 403 | no | `escalate` — insufficient role; do not retry as-is |
| `ER:EXT` | `external_service_failed` | 502 | yes | `backoff_retry` — exponential backoff |
| `ER:NIMP` | `not_implemented` | 501 | no | `abandon` — unsupported operation |
| `ER:INT` | `internal_error` | 500 | no | `escalate` — server fault; retry at most once, then report `instance` |

### Epistemic remediations (ADR-0016)

A FRAME law violation is `422 ER:VAL` like any other rejection, but
`correct_field` cannot satisfy it — there is no field edit that adds evidence
or resolves a contradiction. Six actions name the epistemic move instead, each
carrying the object to act on:

| `remediation.action` | emitted by (`law` · `rule`) | what the agent does |
|---|---|---|
| `add_evidence` | `C2` · `claim-evidence-law` | POST an `/evidence` row for `claimId` whose `evidenceType` is in `acceptableEvidenceTypes`, then retry |
| `record_verification` | `C2` · `claim-verification-record` | POST a `/verifications` row for `claimId` with `result: true`, then retry |
| `dispose_claim` | `VISION:methodic-doubt` · `use-forces-disposition` | record `disposition` for every id in `claimIds` in `frameSessionId`, then retry |
| `resolve_conflict` | `VISION:contradiction` · `conflict-quarantine` | resolve the `contradicts` edge for `claimIds` (scope repair first), then retry |
| `raise_strength` | `ADR-0011:evidence-strength` · `min-strength-not-met` | add evidence at or above `minStrength` for `claimId`, then retry |
| `supersede_instead` | `ADR-0003:claim-transition-matrix` · `claim-transition-matrix` | do not rewrite `claimId` — supersede it with a new claim (or refute it with `E:CTR`) |

The two halves of C2 are reported **in order**: a claim with no evidence gets
`add_evidence`; once evidence exists it gets `record_verification`. Following
them in sequence reaches `VRF` deterministically.

An action is published **only** if a gate emits it. `supply_certificate`,
`read_citation` and `narrow_scope` are deliberately absent: uncertified
negatives and unread citations are *reported* by the sweep, never refused, and
no scope-widening gate exists. A vocabulary entry with no emitter would be
advertised surface that does not exist.

**The agent contract (one rule):** *branch on `code`, act on `remediation.action`,
retry iff `retryable`.* `ER:REF` is the load-bearing addition — it converts the
two failure modes the fixture load hit (an FK `500` and a silent dangling ref)
into one instruction: *create the named referent, then retry.*

**`detail` is a summary, not a payload.** It is one sentence for the human
reviewer. It never contains serialized structure (the machine copy lives in
`violations[]`) and never contains an upstream service's response body — an
`ER:EXT` detail names the service and the upstream status only.

**Two remediation notes.**
- `ER:NIMP` → `abandon` means *this deployment does not implement it*. When the
  capability is merely **unconfigured** (the triple store with `FUSEKI_URL`
  unset) the remediation is `escalate` instead: an operator action enables it,
  so telling an agent to abandon it would be a wrong instruction.
- `ER:EXT` covers every upstream dependency failure (Fuseki, the canonical
  extractor, the OWL reasoner, arXiv/PubMed) — including transport errors and an
  open circuit breaker. These used to surface as `ER:INT`/`escalate`, which told
  an agent to stop and page a human over a retryable dependency blip.

**Canonical example** — a reference that does not resolve:
```json
{
  "type": "/errors/reference_not_found",
  "title": "reference_not_found",
  "status": 422,
  "code": "ER:REF",
  "retryable": false,
  "law": "reference-policy:STRICT",
  "instance": "req_01J8Z…",
  "detail": "evidence.claimId 'claim:reduction' does not resolve to a claim",
  "violations": [
    { "path": "/claimId", "value": "claim:reduction", "rule": "reference-exists",
      "expected": "claims", "policy": "STRICT" }
  ],
  "remediation": { "action": "create_referent", "resource": "claims",
                   "businessKey": "claim:reduction", "then": "retry" }
}
```

**Second example** — a law refusing a claim transition. ADR-0003 fixes this at
422/`ER:VAL`; what makes it actionable is that the matrix's legal targets ride
in `violations[].allowed`, so the agent never has to parse `detail` or make a
second call to `GET /frame/vocabulary` to learn its next move:
```json
{
  "type": "/errors/validation_failed",
  "title": "validation_failed",
  "status": 422,
  "code": "ER:VAL",
  "retryable": false,
  "law": "ADR-0003:claim-transition-matrix",
  "instance": "req_01J8Z…",
  "detail": "illegal claim transition VRF -> ASR: VRF may only be refuted (E:CTR) or superseded; other demotions require supersession",
  "violations": [
    { "path": "/qualityStatus", "value": "ASR", "rule": "claim-transition-matrix",
      "expected": "illegal claim transition VRF -> ASR: …", "allowed": ["VRF", "RFT"] }
  ],
  "remediation": { "action": "correct_field" }
}
```

**Third example** — a rule no field correction can satisfy. A cycle has no
offending *value*; the edge itself cannot exist, so the remediation is
`abandon` rather than `correct_field`:
```json
{
  "type": "/errors/validation_failed",
  "title": "validation_failed",
  "status": 422,
  "code": "ER:VAL",
  "retryable": false,
  "law": "C5",
  "detail": "cycle through claim:a -> claim:b",
  "violations": [
    { "path": "/claimRelationships", "value": "cycle through claim:a -> claim:b",
      "rule": "claim-dag-acyclic", "expected": "cycle through claim:a -> claim:b" }
  ],
  "remediation": { "action": "abandon" }
}
```

A producing agent reads `code: "ER:REF"` → `remediation.action: "create_referent"`
→ `POST /claims` for `claim:reduction` → retry the original write. No prose parsed;
the loop is deterministic. ADVISORY-policy references never raise `ER:REF`; they
succeed and emit a separate dangling-advisory signal (an operator metric, not an
agent error).
