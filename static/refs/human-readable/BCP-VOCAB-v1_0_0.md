---
title: "BCP-VOCAB — Breakthrough Cognition Patterns Vocabulary"
version: "1.0.0"
date: 2026-02-24
companion_to: "BCP v1.2"
compatible_with:
  - "EPCL v1.1.0"
  - "TRAIL v0.1.0"
disclaimer: >
  No information in this document should be taken for granted.
  Any statement or premise not backed by a real logical definition
  or verifiable reference may be invalid, erroneous, or a hallucination.
  This vocabulary is a PROPOSED controlled phraseology, not an
  established standard. Terms are defined operationally — their
  validity depends on correct application to historical cases,
  not on this document's authority. Classifications of historical
  breakthroughs are interpretive and open to dispute.
---

# BCP-VOCAB — Breakthrough Cognition Patterns Vocabulary

## 1. Purpose

BCP-VOCAB is a controlled phraseology for the Breakthrough Cognition
Patterns Specification (BCP). It eliminates ambiguity when classifying
paradigm-level breakthroughs, assigning operators, and communicating
about the structure of problem systems.

**BCP** answers: *What structural move caused this breakthrough?*
**EPCL** answers: *Where are we?* (epistemic state of a problem)
**TRAIL** answers: *How did we get here?* (procedural history)

Together they can form a complete analytical record: structural
diagnosis (BCP) + epistemic state (EPCL) + procedural history (TRAIL).

**Design principle:** Inherited from EPCL — every term has exactly
ONE meaning. If a term could mean two things, it is split into two
terms. If two terms could mean the same thing, one is eliminated.

**Additional principle:** Every classification must be DEFEASIBLE.
A historical breakthrough's operator assignment is a judgment, not
a theorem. The vocabulary enforces that assignments carry explicit
confidence markers and are open to reclassification under stated
conditions.

---

## 2. Core Axioms

These axioms are NON-NEGOTIABLE within the BCP framework.
Violating them invalidates an operator classification.

```
AX-B1  CLASSIFICATION ≠ EXPLANATION
       Assigning an operator to a breakthrough describes WHAT
       structural layer changed. It does not explain WHY the
       discoverer was able to see the move.
       (Mirrors EPCL AX-1: UNABLE ≠ IMPOSSIBLE.)

AX-B2  PRIMARY ≠ ONLY
       A primary operator assignment does not deny that other
       operators contributed. Every classification may carry
       secondary labels. Omitting secondary labels is a
       simplification, not a claim of single-operator sufficiency.

AX-B3  TAXONOMY ≠ ONTOLOGY
       The operator set is a candidate basis for DESCRIBING
       breakthroughs, not a claim about the actual cognitive
       mechanism that produced them. The map is not the territory.

AX-B4  CO-OCCURRENCE ≠ DEPENDENCE
       Two operators that frequently co-occur (e.g., SBO-6 and
       SBO-2) are not thereby the same operator. Independence
       means they target different layers, not that they never
       co-occur.

AX-B5  GENERATIVE ≠ STRUCTURAL
       GBO operators describe how a candidate transformation was
       FOUND (search process). SBO operators describe what
       transformation was APPLIED (to a layer of S). Conflating
       them causes misclassification. A breakthrough where GBO-1
       was the generative source and SBO-4 was the structural
       result is NOT "primarily GBO-1."

AX-B6  INCREMENTAL ≠ PARADIGM
       Not every important advance is a breakthrough. The minimal
       breakthrough condition (BCP §7) must be checked. Applying
       operator labels to incremental work inflates the taxonomy
       and destroys discriminative power.

AX-B7  RECLASSIFICATION ≠ ERROR
       Changing a breakthrough's operator assignment in light of
       better analysis is normal scholarship, not a defect. The
       changelog records the change and the reason.
       (Mirrors TRAIL AX-T6: history is immutable — corrections
       are new entries, not edits.)
```

---

## 3. Problem System Terms

### 3.1 System Tuple

The problem system S is the foundational object. All structural
operators act on one or more of its layers.

| Term | Code | Definition |
|------|------|------------|
| **PROBLEM_SYSTEM** | `S` | A structured domain: the full tuple $(O, A, R, C, I, M)$ |
| **ONTOLOGY** | `S:O` | What objects / entities exist in the domain |
| **AXIOMS** | `S:A` | Foundational assumptions governing the domain |
| **REPRESENTATION** | `S:R` | Symbolic language or formal encoding |
| **CONSTRAINTS** | `S:C` | Feasible region; boundary conditions |
| **INVARIANTS** | `S:I` | Conserved or monotone quantities |
| **META_LAYER** | `S:M` | Provability, decidability, logical container |

### 3.2 System Rules

```
RULE S-1: Every operator classification MUST identify which layer(s)
          of S are transformed.
RULE S-2: A layer is TRANSFORMED if the post-breakthrough system S'
          differs from S in that component.
RULE S-3: "Differs" means: the set of admissible objects, assumptions,
          encodings, constraints, invariants, or meta-properties has
          changed — not merely that a new theorem was proved WITHIN
          the existing layer.
RULE S-4: If no layer of S is transformed, the advance does NOT
          qualify as a breakthrough under BCP (see §7, AX-B6).
```

---

## 4. Structural Breakthrough Operator Terms

### 4.1 Operator Vocabulary

| Operator | Code | Primary Layer | One-Line Definition |
|----------|------|---------------|---------------------|
| **FRAME_INVERSION** | `SBO-1` | Axioms (A) | Replace a foundational assumption with an alternative |
| **ONTOLOGY_EXPANSION** | `SBO-2` | Ontology (O) | Generalize the object class; old objects become special cases |
| **DIMENSIONAL_LIFT** | `SBO-3` | Embedding space (R/O) | Embed same objects into a richer ambient space |
| **REPRESENTATION_SHIFT** | `SBO-4` | Representation (R) | Re-encode in a new formal language; same ontology |
| **INVARIANT_DISCOVERY** | `SBO-5` | Invariants (I) | Identify a conserved or monotone quantity |
| **CONSTRAINT_RELAXATION** | `SBO-6` | Constraints (C) | Weaken constraints; solve broader problem, recover original |
| **META_LEVEL_ESCAPE** | `SBO-7` | Meta-layer (M) | Prove impossibility, undecidability, or independence in a meta-system |

### 4.2 Operator Usage Rules

```
RULE OP-1: An SBO code is assigned only when the corresponding
           diagnostic tests (BCP §2, per operator) are satisfied.
RULE OP-2: If fewer than 2 of 3 diagnostic tests are affirmative,
           the assignment has status CONJECTURED (maps to EPCL CNJ).
           If all 3 are affirmative, the assignment has status
           VERIFIED (maps to EPCL VRF).
RULE OP-3: SBO-3 vs SBO-2 disambiguation: SBO-3 requires that the
           SAME objects are embedded into a richer space (recoverable
           by projection). SBO-2 requires that the OBJECT CLASS
           ITSELF is generalized.
RULE OP-4: SBO-7 requires a result proved IN a meta-system about
           S, not merely a difficult result within S.
```

### 4.3 Discriminating Criteria (Boundary Cases)

These rules resolve ambiguity when two operators could plausibly apply
as PRIMARY. They do not prevent dual assignment (primary + secondary).

| Boundary | Criterion |
|----------|-----------|
| SBO-2 vs SBO-3 | Are the objects themselves generalized (SBO-2), or are the same objects placed in a new ambient space (SBO-3)? |
| SBO-4 vs SBO-2 | Does the ontology change (SBO-2), or only the encoding of the same ontology (SBO-4)? |
| SBO-6 vs SBO-2 | Does relaxation introduce genuinely new first-class objects (→ secondary SBO-2), or only broaden the feasible set for existing objects? |
| SBO-1 vs SBO-7 | Does the move replace an assumption within the system (SBO-1), or prove a limitation about the system from outside it (SBO-7)? |
| SBO-5 vs SBO-6 | Does the advance identify a new invariant/monotone quantity (SBO-5), or weaken a constraint to make the problem tractable (SBO-6)? An invariant that induces constraints is still primarily SBO-5. |

---

## 5. Generative Breakthrough Operator Terms

### 5.1 Operator Vocabulary

| Operator | Code | Acts On | One-Line Definition |
|----------|------|---------|---------------------|
| **STRUCTURAL_ANALOGY_TRANSFER** | `GBO-1` | Search process | Map relational structure (not surface features) from source to target domain |
| **AESTHETIC_COMPRESSION_DETECTION** | `GBO-2` | Search process | Select candidate structures by perceived symmetry, simplicity, or inevitability |

### 5.2 Generative Operator Rules

```
RULE GO-1: A GBO code describes HOW the breakthrough was FOUND
           (the search heuristic), not WHAT structural change
           resulted. (Mirrors AX-B5.)
RULE GO-2: GBO-1 requires explicit relational mapping, not mere
           surface similarity between domains.
RULE GO-3: GBO-2 is the LEAST FORMALLY GROUNDED operator. Its
           assignment is always status CONJECTURED unless the
           discoverer explicitly documented aesthetic selection
           criteria prior to formal proof.
RULE GO-4: A breakthrough classified with a GBO primary and no
           SBO is INCOMPLETE — every breakthrough that satisfies
           the minimal breakthrough condition must have at least
           one SBO that records which layer of S was transformed.
           GBO describes the path to the SBO, not an alternative
           to it.
```

---

## 6. Classification Terms

### 6.1 Assignment Vocabulary

| Term | Code | Definition |
|------|------|------------|
| **PRIMARY** | `CL:PRI` | The operator whose transformation is most essential to the advance; the "load-bearing" structural move |
| **SECONDARY** | `CL:SEC` | A layer additionally transformed as a consequence or precondition of the primary |
| **GENERATIVE_SOURCE** | `CL:GEN` | A GBO that guided the discoverer toward the structural move, without itself being a structural transformation |
| **UNCLASSIFIED** | `CL:UNC` | Operator assignment has not been attempted |
| **DISPUTED** | `CL:DIS` | Two or more plausible primary assignments exist; no principled resolution has been found |

### 6.2 Assignment Status

Each operator assignment carries an epistemic status, using EPCL
codes where applicable:

| Status | EPCL Map | Definition |
|--------|----------|------------|
| **VERIFIED** | `VRF` | All 3 diagnostic tests affirmative; assignment supported by primary literature |
| **DERIVED** | `DRV` | Assignment follows from verified analysis of the breakthrough's structure |
| **CONJECTURED** | `CNJ` | Plausible but fewer than 2 diagnostic tests conclusively affirmative |
| **DISPUTED** | — | Multiple valid readings coexist without principled resolution |

### 6.3 Assignment Rules

```
RULE CL-1: Every breakthrough classification MUST have exactly ONE
           primary SBO assignment (CL:PRI).
RULE CL-2: CL:SEC and CL:GEN labels are optional but encouraged.
RULE CL-3: CL:DIS is valid. It is never wrong to say DISPUTED.
           (Mirrors EPCL: V:UNA is always valid.)
RULE CL-4: A classification with CL:PRI status CNJ should list
           the alternative reading(s) that would apply if the
           primary assignment is rejected.
RULE CL-5: Reclassification replaces the old CL:PRI in the
           current version. The old assignment is preserved in
           the changelog. (Mirrors AX-B7.)
RULE CL-6: When a GBO is the GENERATIVE SOURCE, it is labeled
           CL:GEN, never CL:PRI. The structural SBO that resulted
           receives CL:PRI. (Enforces AX-B5.)
```

---

## 7. Breakthrough Event Terms

### 7.1 Phase Vocabulary

| Phase | Code | Definition | Observable Artifact |
|-------|------|------------|---------------------|
| **AMBIGUITY_TOLERANCE** | `PH-1` | Prolonged engagement with unresolved partial structure | Extended timelines; failed approaches in notebooks/correspondence |
| **GBO_ACTIVATION** | `PH-2` | A generative operator fires: analogy, aesthetic signal, or compression argument | Cross-domain references; aesthetic language in drafts |
| **SBO_APPLICATION** | `PH-3` | One or more structural operators transform a layer of S | Definitional shift in S documentable in published work |
| **GLOBAL_COHERENCE** | `PH-4` | Many lemmas, phenomena, or special cases become instances of one principle | Unification visible in theorem structure |
| **FORMALIZATION** | `PH-5` | Paper, book, or axiomatization appears | Publication |

### 7.2 Phase Rules

```
RULE PH-1: The phase sequence is a TYPICAL pattern, not a
           universal law. Not all breakthroughs follow all five
           phases. Phases may overlap or iterate.
RULE PH-2: PH-2 (GBO activation) may be absent — some structural
           moves occur without a documented generative source.
RULE PH-3: PH-3 (SBO application) is MANDATORY for a breakthrough
           to qualify under BCP §7. Without it, there is no
           structural transformation and thus no breakthrough.
```

---

## 8. Qualification Terms

### 8.1 Minimal Breakthrough Condition

| Condition | Code | Definition |
|-----------|------|------------|
| **LAYER_MODIFICATION** | `MBC-1` | At least one structural layer of S is transformed |
| **COMPLEXITY_REDUCTION** | `MBC-2` | Global complexity is reduced or hidden simplicity is revealed |
| **DOWNSTREAM_REORGANIZATION** | `MBC-3` | The approach to a class of problems — not just one result — changes |
| **NON_INCREMENTAL** | `MBC-4` | The transformation is not reducible to incremental optimization within the existing framework |

### 8.2 Qualification Rules

```
RULE MBC-1: ALL four conditions must hold for a breakthrough
            classification. Failing any one disqualifies.
RULE MBC-2: Negative examples (BCP §7) demonstrate exclusion.
            A claimed breakthrough that matches a negative-example
            pattern should be re-examined.
RULE MBC-3: MBC-4 is the hardest to assess. Heuristic: if the
            advance could have been found by systematic search
            within the existing framework (without changing any
            layer of S), it is incremental.
```

### 8.3 Negative Example Vocabulary

These terms classify WHY an advance fails the minimal breakthrough
condition, for use in negative-control analyses:

| Reason | Code | Definition |
|--------|------|------------|
| **WITHIN_FRAMEWORK** | `NQ:WFR` | Operates entirely within existing S; no layer transformed. Fails MBC-1. |
| **CONFIRMATION** | `NQ:CNF` | Empirically confirms existing theory without structural change. Fails MBC-1, MBC-3. |
| **ENGINEERING** | `NQ:ENG` | Significant practical impact but no transformation of S. Fails MBC-1, MBC-4. |
| **REFINEMENT** | `NQ:REF` | Improves a known result (tighter bound, faster algorithm) without changing approach. Fails MBC-4. |

---

## 9. Meta-Observation Terms

### 9.1 Cognitive Characteristic Vocabulary

| Characteristic | Code | Definition |
|----------------|------|------------|
| **STRUCTURAL_MOBILITY** | `MC-1` | Capacity to shift attention across layers of S |
| **ABSTRACTION_INSTABILITY_TOLERANCE** | `MC-2` | Willingness to operate without a stable framework while constructing a new one |
| **META_COGNITIVE_RECURSION** | `MC-3` | Ability to reason about the structure of one's own reasoning |
| **LOW_REPRESENTATION_ATTACHMENT** | `MC-4` | Willingness to abandon a working encoding when a better one might exist |

### 9.2 Usage Note

```
RULE MC-1: These terms are DESCRIPTIVE, not diagnostic.
           They characterize breakthrough cognition as observed
           in historical cases. They are NOT screening criteria
           for identifying future breakthroughs or breakthrough-
           capable agents.
```

---

## 10. Independence and Composition Terms

### 10.1 Vocabulary

| Term | Code | Definition |
|------|------|------------|
| **CANDIDATE_BASIS_SET** | `IND:CBS` | The 7 SBOs are conjectured to be approximately independent: each targets a distinct primary layer. Full independence is an open empirical question. |
| **APPROXIMATE_INDEPENDENCE** | `IND:APX` | Operators target different layers but may co-occur. Co-occurrence does not imply dependence (AX-B4). |
| **OPERATOR_COMPOSITION** | `IND:CMP` | A breakthrough that requires multiple SBOs applied in sequence or simultaneously. Recorded via CL:PRI + CL:SEC labels. |

### 10.2 Independence Rules

```
RULE IND-1: The independence claim is a CONJECTURE, not a theorem.
            It may be falsified by demonstrating that one SBO is
            systematically reducible to a composition of others
            across a benchmark corpus.
RULE IND-2: Co-occurrence frequency in historical cases is NOT
            evidence of dependence. Two operators that always
            co-occur may still target different layers.
RULE IND-3: If an operator is shown to be systematically reducible,
            it is REMOVED from the candidate basis set in a major
            version bump (AX-B7 applies: the old set is preserved
            in the changelog).
```

---

## 11. Cross-Compatibility with EPCL and TRAIL

### 11.1 Mapping Table

BCP classifications can be attached to EPCL analyses. The mapping:

| BCP Concept | EPCL Analog | Relationship |
|-------------|-------------|--------------|
| Operator assignment status | Epistemic status (§3) | BCP uses EPCL codes (VRF, DRV, CNJ) for assignment confidence |
| Diagnostic test result | Clause check (§6) | Each diagnostic test maps to a checkable clause |
| Disputed classification | V:UNA | CL:DIS is the BCP analog of honest inability to determine |
| Reclassification | NEW_CLAIM after RFT | Old assignment preserved; new one supersedes |
| Negative example | V:UNA + CHANGE_CONDITION | Advance fails MBC; conditions for requalification stated |
| (TRAIL outcome of a negative example) | `TO:SOL` without breakthrough | A trial that *solves* its problem but is not a paradigm shift (see §11.2) |

### 11.2 Mapping to TRAIL

BCP operator identification can appear in TRAIL insight records:

| BCP Concept | TRAIL Analog | Relationship |
|-------------|--------------|--------------|
| SBO application | STRATEGY.type | An SBO move during problem-solving maps to a strategy classification |
| GBO-1 (analogy) | ST:ANA | Structural analogy transfer maps to the ANALOGY strategy type |
| Operator composition | Multi-trial record | Complex breakthroughs with multiple SBOs may correspond to multi-trial sequences |
| Negative example (NQ:*) | Outcome TO:SOL without breakthrough | Successful trial that solves the problem but does not constitute a paradigm shift |

### 11.3 Integration Rules

```
RULE INT-1: BCP does not redefine any EPCL or TRAIL term.
            Where a BCP term has an EPCL analog, the EPCL
            definition governs the shared semantics.
RULE INT-2: A BCP operator assignment attached to an EPCL
            assertion appears in the BOUNDARY section (EPCL §8.1)
            as contextual information, not as a clause.
RULE INT-3: A BCP reclassification does not alter the EPCL
            verdict for the underlying mathematical problem.
            BCP classifies the BREAKTHROUGH, not the PROBLEM.
```

---

## 12. Anti-Patterns (NEVER DO)

| Anti-Pattern | Code | What Happens | Correct Alternative |
|---|---|---|---|
| Assigning SBO without checking diagnostic tests | `AP-B1` | Unjustified classification | Check tests; assign status CNJ if tests are inconclusive |
| Claiming operator is "obviously" primary | `AP-B2` | Missing reasoning | State which diagnostic tests are affirmative and why |
| Using GBO as primary when an SBO was applied | `AP-B3` | Conflates search with structure (AX-B5) | GBO is CL:GEN; the resulting SBO is CL:PRI |
| Labeling incremental work as a breakthrough | `AP-B4` | Taxonomy inflation (AX-B6) | Check MBC-1 through MBC-4; use NQ:* codes if fails |
| "This breakthrough used all 7 operators" | `AP-B5` | Vacuous classification | Identify the load-bearing primary; add only evidenced secondaries |
| Treating co-occurrence as dependence | `AP-B6` | False reduction of operator set (AX-B4) | Note co-occurrence; test for systematic reducibility separately |
| Citing operator assignment as historical fact | `AP-B7` | Reification of taxonomy (AX-B3) | State explicitly: "classified as SBO-X under BCP" |
| Reclassifying without changelog entry | `AP-B8` | Lost audit trail (AX-B7) | Record old assignment, new assignment, and reason in changelog |
| Assigning GBO-2 with status VRF | `AP-B9` | GBO-2 lacks formal grounding for VRF (GO-3) | Use CNJ unless discoverer explicitly documented aesthetic criteria |
| Applying SBO-3 when objects themselves generalized | `AP-B10` | SBO-3/SBO-2 confusion (OP-3) | Same objects embedded → SBO-3. Object class generalized → SBO-2 |

---

## 13. Glossary

| Term | Analog | Meaning |
|------|--------|---------|
| BCP | — | Breakthrough Cognition Patterns (this framework) |
| BCP-VOCAB | ICAO phraseology / EPCL | This controlled vocabulary |
| S | EPCL: ASSERTION | The problem system: the tuple (O, A, R, C, I, M) |
| S:O through S:M | EPCL: CLAUSE types | The six layers of a problem system |
| SBO-1 through SBO-7 | TRAIL: STRATEGY types | Structural breakthrough operators (act on S) |
| GBO-1, GBO-2 | TRAIL: STRATEGY.type (GBO-1 ↔ ST:ANA) | Generative breakthrough operators (act on search) |
| CL:PRI | Primary diagnosis | The load-bearing structural operator |
| CL:SEC | Secondary finding | Supporting structural transformation |
| CL:GEN | Causal factor | The generative source (how the SBO was found) |
| CL:DIS | EPCL: V:UNA | Honest inability to determine primary operator |
| CL:UNC | EPCL: UNK | Classification not yet attempted |
| MBC-1 through MBC-4 | EPCL: verdict-critical clauses | The four conditions gating breakthrough qualification |
| NQ:* | TRAIL: TO:SOL without breakthrough | Why a *solved* advance still fails the minimal breakthrough condition (it succeeded, but is not a paradigm shift — not a TO:FAL trial) |
| PH-1 through PH-5 | TRAIL: trial phases | The five phases of a breakthrough event |
| MC-1 through MC-4 | — | Cognitive characteristics of breakthrough agents |
| IND:CBS | — | The candidate-basis-set claim for operator independence |
| IND:CMP | TRAIL: multi-trial | A breakthrough composed of multiple operators |
| AP-B* | EPCL: AP-* / TRAIL: TP:* | Documented anti-patterns for BCP classification |
| Diagnostic test | EPCL: CLAUSE_CHECK | Per-operator yes/no questions that ground an assignment |
| Changelog | TRAIL: AX-T6 | Immutable record of reclassifications |

---

## 14. Quick Reference Card

### Operator Codes

```
Structural:
  SBO-1  FRAME_INVERSION          →  S:A
  SBO-2  ONTOLOGY_EXPANSION       →  S:O
  SBO-3  DIMENSIONAL_LIFT         →  S:R/O (embedding)
  SBO-4  REPRESENTATION_SHIFT     →  S:R
  SBO-5  INVARIANT_DISCOVERY      →  S:I
  SBO-6  CONSTRAINT_RELAXATION    →  S:C
  SBO-7  META_LEVEL_ESCAPE        →  S:M

Generative:
  GBO-1  STRUCTURAL_ANALOGY_TRANSFER      →  search process
  GBO-2  AESTHETIC_COMPRESSION_DETECTION   →  search process
```

### Classification Template

```
BREAKTHROUGH: [name, year]
  PRIMARY:   [SBO-X] | status: [VRF|DRV|CNJ] | layer: [S:_]
  SECONDARY: [SBO-Y] | status: [VRF|DRV|CNJ] | layer: [S:_]  (optional)
  GENERATIVE: [GBO-Z] | status: [VRF|DRV|CNJ]                (optional)
  MBC CHECK: [MBC-1: Y/N] [MBC-2: Y/N] [MBC-3: Y/N] [MBC-4: Y/N]
  DISPUTED:  [Y/N] — if Y, state alternative reading
  REF: [primary source]
```

### Negative Example Template

```
ADVANCE: [name, year]
  FAILS: [NQ:code] — [reason]
  MBC CHECK: [which conditions fail, and why]
  REF: [primary source]
```

---

## 15. Versioning

BCP-VOCAB is extensible using the same conventions as EPCL §13
and TRAIL §15:

- New operator codes require a proposal with: definition, layer
  mapping, 3 diagnostic tests, at least 2 historical examples.
- New NQ codes require a proposal with: definition, MBC failure
  mapping, at least 1 negative example.
- Anti-patterns are added as discovered in classification practice.
- Version bumps: patch (new AP-B*), minor (new terms/rules),
  major (axiom changes or operator set modification).

Current taxonomy sizes (v1.0.0):
- 7 axioms (AX-B1 through AX-B7)
- 7 structural operators (SBO-1 through SBO-7)
- 2 generative operators (GBO-1, GBO-2)
- 6 system layer codes (S:O through S:M)
- 5 classification labels (CL:PRI, CL:SEC, CL:GEN, CL:UNC, CL:DIS)
- 4 assignment statuses (VRF, DRV, CNJ, DISPUTED)
- 5 breakthrough phases (PH-1 through PH-5)
- 4 minimal breakthrough conditions (MBC-1 through MBC-4)
- 4 negative-qualification codes (NQ:WFR, NQ:CNF, NQ:ENG, NQ:REF)
- 4 meta-cognitive characteristics (MC-1 through MC-4)
- 3 independence terms (IND:CBS, IND:APX, IND:CMP)
- 10 anti-patterns (AP-B1 through AP-B10)
- 5 discriminating criteria (boundary cases)

All terms are designed to be:
- **Unambiguous** — one term, one meaning
- **Defeasible** — classifications carry status and are open to revision
- **Compatible** — references EPCL and TRAIL, never redefines them
- **Auditable** — every assignment has a derivation trail
- **Honest** — CL:DIS and CL:UNC are never wrong
