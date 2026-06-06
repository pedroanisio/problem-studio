---
title: "TRAIL → OWL 2 Mapping — Design Notes and Expressivity Analysis"
version: "0.1.0-owl-draft"
date: 2026-06-06
source_spec: "TRAIL v0.1.0 (supplied document); anchored to EPCL v1.1.0"
artifacts:
  - "trail.ttl (OWL 2 DL, Turtle; owl:imports the EPCL ontology)"
  - "epcl.ttl (the imported EPCL mapping)"
disclaimer: >
  No information in this document should be taken for granted. Any statement or
  premise not backed by a real logical definition or a verifiable reference may
  be invalid, erroneous, or a hallucination. The IRIs https://w3id.org/trail#
  and https://w3id.org/epcl# are PROPOSED placeholders, not registered
  namespaces. This is a PROPOSED mapping of a PROPOSED spec; its validity
  depends on correct implementation, not on this document's authority. Claims
  marked "verified" were checked with the HermiT reasoner (owlready2) or pySHACL
  on 2026-06-06; unmarked claims are design assertions to be confirmed
  independently.
---

# TRAIL → OWL 2 Mapping

## 1. Scope and the central finding

The TRAIL mapping reaches the **same conclusion as the EPCL mapping, for the
same reason**, and the parallel is exact. TRAIL is half controlled-vocabulary
(records of what was tried) and half procedural logic (the *frontier* is
computed, timestamps must be ordered, history is append-only). OWL 2 DL is a
good fit for the first half and the wrong instrument for the second.

The one structural difference from EPCL is that **TRAIL reuses EPCL's
vocabularies rather than redefining them**, exactly as TRAIL §1 (Compatibility)
requires. The OWL form of that requirement is `owl:imports`: `trail.ttl` imports
`epcl.ttl` and reuses `epcl:EpistemicStatus`, `epcl:EvidenceType`,
`epcl:VerificationGradeEvidence`, `epcl:Clause`, and `epcl:SatisfiedClause`. This
was verified to work across the import boundary by the reasoner (see §5, T5).

| Layer | Mechanism | What it covers |
|---|---|---|
| Taxonomy + structure | **OWL 2 DL** (`trail.ttl`) | 10 vocabularies, the strategy/execution fault split (AX-T4), required fields, the contradiction cases of RULE T-4 and RULE TO-1 |
| Validation + closure + time | **SHACL** | Timestamp ordering (T-1/T-2/T-3), required-field presence, frontier-derivation checks |
| Derivation + judgement | **SWRL / code** | The FRONTIER itself (FR-1/FR-4), priority ordering (XA-3), isomorphism detection (AX-T5) |

**The frontier is to TRAIL what confidence is to EPCL**: a value the spec says
is *derived, never authored* (RULE FR-1). Derivation by aggregation over a trial
set is outside OWL DL. It belongs in SHACL-SPARQL or code, demonstrated in §6.

---

## 2. Object model and cross-ontology reuse

```
TrailRecord ──anchoredTo──▶ epcl:Analysis          (the EPCL assertion)
            ──hasTrial──▶ Trial
            ──hasFrontierEntry──▶ FrontierEntry ──frontierStatus──▶ FrontierStatus {FR:*}

Trial ──hasStrategy──▶  Strategy  ──strategyType──▶ StrategyType {ST:*}
                                  ──strategyBasis──▶ StrategyBasis {SB:*}
                                  ──novelty──▶       Novelty {NV:*}
      ──hasExecution──▶ Execution ──haltedReason──▶  HaltReason {HR:*}
                                  ──hasStep──▶ Step ──stepStatus──▶   epcl:EpistemicStatus   (REUSED)
                                                    ──stepEvidenceType▶ epcl:EvidenceType     (REUSED)
      ──hasOutcome──▶   OutcomeType {TO:*}
      ──hasFailureMode▶ FailureMode {FM:*} ──hasFault──▶ Fault {Strategy,Execution,Neither,Unknown}
      ──targets──▶      epcl:Clause                                                          (REUSED)
      ──hasInsight──▶   Insight ──insightConfidence──▶ epcl:EvidenceType                     (REUSED)
      ──blockedBy──▶    Trial
```

`hasFaultAttribution` is a **property chain**: `hasFailureMode ∘ hasFault`. A
reasoner therefore lifts the fault from the failure mode up to the trial,
realizing AX-T4 as inference rather than as a manually-copied field.

---

## 3. Term-by-term mapping

### 3.1 Vocabularies (§4–§10)

All ten TRAIL term sets — strategy types (11), bases (7), novelty (4), halt
reasons (8), outcomes (6), failure modes (8), insight types (8), insight scopes
(4), artifact types (7), frontier statuses (6) — plus the derived **Fault** set
(4) are modeled identically to EPCL: an `owl:Class` defined by `owl:oneOf` over
`owl:NamedIndividual` members, with `owl:AllDifferent` and the value-set classes
declared `owl:AllDisjointClasses`. `skos:notation` preserves the original codes
(`"ST:CON"`, `"FM:SUN"`, …).

Two vocabularies carry data attributes:

- Each **FailureMode** individual has a fixed `hasFault` (FM:SUN/SIN/PRE →
  Strategy; FM:EXE/EXI → Execution; FM:CPX/KNG → Neither; FM:UND → Unknown),
  encoding the §7.1 FAULT column and RULE FM-6.
- Each orderable **FrontierStatus** has a `priorityRank` (FR:PRM=1, FR:RTY=2,
  FR:VIA=3, FR:UNT=4) encoding the XA-3 pursue order. FR:DED and FR:BLK are not
  in the pursue ordering and carry no rank.

### 3.2 Axioms (§2)

| Axiom | OWL treatment | Verified? |
|---|---|---|
| AX-T1 (FAILED ⇒ ≥1 insight) | `FailedTrial ⊑ ≥1 hasInsight` | descriptive (OWA; see §5) |
| AX-T2 (ABANDONED ≠ IMPOSSIBLE) | usage discipline, mirrors EPCL AX-1 — no axiom needed; OWL never draws that inference itself | n/a |
| AX-T3 (PARTIAL ≠ WRONG) | outcomes `TO:PAR` and `TO:FAL` are distinct individuals; the *judgement* of which applies is procedural | partial |
| AX-T4 (STRATEGY ≠ EXECUTION) | **property chain** `hasFaultAttribution`; `StrategyFaultTrial` / `ExecutionFaultTrial` defined classes | **yes — HermiT, T2/T3** |
| AX-T5 (no isomorphic retries) | isomorphism detection is domain-specific/undecidable; OWL can hold the `NV:ISO` flag but not detect it | code |
| AX-T6 (history immutable) | append-only / supersede is a governance property of the store, not a static-ontology fact | code/SHACL |
| AX-T7 (insight grounded) | `insightTrial` functional links each insight to its trial | structural |

### 3.3 Rules

| Rule | OWL treatment | Verified? |
|---|---|---|
| RULE TO-1 (SOLVED ⇒ all targets CS:SAT) | `SolvedTrial ⊑ ∀targets.epcl:SatisfiedClause` (reuses EPCL) — catches contradictions | **yes — HermiT, T5** |
| RULE T-4 (blocked_by ⇒ FAILED/EXCLUDED) | `Trial ⊑ ∀blockedBy.BlockingEligibleTrial` where eligible = outcome ∈ {TO:FAL, TO:EXC} | **yes — HermiT, T4/T4b** |
| RULE FM-1 (FM:SUN excludes strategy) | `StrategyFaultTrial` is derivable; the *frontier consequence* (FR:DED) is derivation | partial → SHACL/code |
| RULE FM-2/FM-3 (FM:EXE/EXI preserve strategy) | `ExecutionFaultTrial` derivable; "still retryable" is frontier derivation | partial → SHACL/code |
| RULE TO-2 (FAILED ⇒ insight/exclusion) | = AX-T1 axiom | descriptive (OWA) |
| RULE TO-3 (EXCLUDED ⇒ evidence ≥ Medium) | `ExcludedTrial ⊑ ∃hasInsight.(∃insightConfidence.epcl:VerificationGradeEvidence)` | descriptive (OWA) |
| RULE NV-1/NV-3 (RETRY needs justification; VARIANT needs diff) | min-cardinality on `noveltyJustification` / `noveltyDiff` | descriptive (OWA) |
| RULE T-1/T-2/T-3 (timestamp ordering) | cross-individual datetime comparison — not in OWL DL | **SHACL — verified §6** |
| RULE FR-1/FR-4 (frontier derived/recomputed) | aggregation over trials — not in OWL DL | **SHACL/code — verified §6** |
| RULE XA-3 (priority order) | `priorityRank` data present; the sort is procedural | data only |

---

## 4. Design decisions

**D1 — Import, don't copy.** `trail.ttl` does `owl:imports <https://w3id.org/epcl>`
and uses EPCL IRIs directly. This is the literal OWL reading of TRAIL §1
("references EPCL terms but does not redefine them"). The alternative — copying
EPCL terms into the `trail:` namespace — would duplicate maintenance and break
the shared semantics the two languages are meant to have.

**D2 — Reuse value sets, not the Claim class, for Step tagging.** A TRAIL Step's
output bears an epistemic status (§5.3). I attached this with trail-local
properties (`stepStatus`, `stepEvidenceType`) whose *ranges* are the EPCL value
sets, rather than declaring `Step ⊑ epcl:Claim`. TRAIL references EPCL's
*vocabularies*, and a TRAIL execution step is not an EPCL claim object; coupling
the classes would over-state the relationship. The value sets are shared; the
object classes are not.

**D3 — AX-T4 as a property chain.** The strategy/execution distinction is the
spec's reason for existing ("a good strategy badly executed looks identical to a
bad strategy unless this distinction is enforced", §1). Modeling fault as an
intrinsic attribute of each failure mode and lifting it via a property chain
makes the distinction a *reasoner-derived* classification, not a field an author
can get wrong independently of the failure mode they chose.

**D4 — Contradiction-form for the checkable rules.** As in EPCL, RULE TO-1 and
RULE T-4 are stated so that a violating instance makes the ontology
*inconsistent*. This fires on explicitly-asserted offending facts; it does not
detect omissions (open-world — §5).

---

## 5. The open-world limit (unchanged from EPCL, restated for TRAIL)

OWL's open-world assumption means **required-field axioms (AX-T1, TO-3, NV-1,
NV-3) do not flag a missing field**. A `FailedTrial` with no stated insight stays
consistent — the reasoner assumes an insight could exist unstated. These axioms
are still useful as *descriptions* (a reasoner infers the field must exist) and
they fire as contradictions only if you close the relevant property. For
omission detection — "this failed trial recorded no insight", the exact thing
AX-T1 is meant to prevent — use SHACL `sh:minCount`, which is closed-world.

The rules that *do* produce contradictions in OWL are the ones over
explicitly-present-but-wrong values: TO-1 (a target clause present and not
satisfied) and T-4 (a blocked_by target present with the wrong outcome). Both
verified in §6.

---

## 6. Verification summary (2026-06-06)

Tooling: rdflib 7.6.0, owlready2 + HermiT (Java 21), pySHACL.

| Test | Mechanism | Result |
|---|---|---|
| Merged EPCL+TRAIL parses | rdflib | 1853 triples, OK |
| Base ontology consistent | HermiT | yes |
| `FM:SUN` trial ⇒ `StrategyFaultTrial` (property chain) | HermiT | inferred |
| `FM:EXE` trial ⇒ `ExecutionFaultTrial` (not strategy-fault) | HermiT | inferred |
| `blocked_by` a `TO:PAR` trial (violates T-4) | HermiT | inconsistent (as intended) |
| `blocked_by` a `TO:FAL` trial (satisfies T-4) | HermiT | consistent |
| `TO:SOL` targeting an unchecked `epcl:Clause` (TO-1, cross-ontology) | HermiT | inconsistent (as intended) |
| Child-before-parent timestamp (T-2) | SHACL | flagged |
| Child-after-parent timestamp (T-2) | SHACL | conforms |
| `FR:DED` justified by `FM:SUN` (FR-2) | SHACL | conforms |
| `FR:DED` justified only by `FM:EXE` — should be `FR:RTY` (FR-2) | SHACL | flagged |

The last SHACL pair is the frontier-derivation core: an execution-error failure
must not mark a strategy DEAD (RULE FM-2 keeps it retryable), and SHACL catches
the misclassification that OWL cannot.

Reproduce:

```bash
pip install rdflib owlready2 pyshacl --break-system-packages
python3 trail_reason_test.py   # HermiT (needs a Java runtime)
python3 trail_shacl_test.py    # pySHACL
```

---

## 7. Issues found in the TRAIL spec (with proposed fixes)

Formalization surfaced three defects in the source document. None breaks the
ontology, but each should be corrected in the spec for consistency.

1. **RULE T-4 cites non-existent outcome codes.** It says blocked_by targets must
   never be "OPEN or UNTRIED", but the outcome vocabulary (§6) is
   {TO:SOL, TO:PAR, TO:FAL, TO:EXC, TO:DEF, TO:SUP} — there is no OPEN or
   UNTRIED outcome; those are *frontier* statuses. **Fix:** reword to "must point
   to trials with outcome TO:FAL or TO:EXC; never TO:SOL, TO:PAR, TO:DEF, or
   TO:SUP." The ontology already encodes this corrected intent.

2. **§10.2 FR:BLK references a non-existent failure mode `FM:DEP`.** The
   failure-mode set (§7.1) has no FM:DEP; the dependency concept appears only as
   the *halt reason* HR:DEP. **Fix:** either reference HR:DEP (plus FM:KNG) as
   the source of FR:BLK, or add an FM:DEP failure mode to §7.1. As written the
   source column points at an undefined code.

3. **`failure_mode` is documented for `TO:FAL` only, but the examples attach it
   to `TO:PAR` trials.** §7 opens "When outcome is TO:FAL, the failure mode
   classifies WHY", yet examples T-002 (TO:PAR, FM:CPX) and T-003 (TO:PAR,
   FM:PRE) record a failure mode on partial trials. **Fix:** state explicitly
   that a failure/halt mode may be recorded for any non-success terminal trial
   (TO:PAR as well as TO:FAL), since a partial trial also stopped for a reason.
   The ontology follows the examples: `hasFailureMode` is permitted on any trial,
   not restricted to `TO:FAL`.

---

## 8. Assessment of the source spec (unbiased, per request)

TRAIL is well-conceived and complements EPCL cleanly: EPCL records *state*,
TRAIL records *history*, and the two share one vocabulary. The strategy/execution
distinction (AX-T4) is the spec's strongest idea and the one most worth enforcing
mechanically — which the property-chain encoding does. The append-only audit
discipline (AX-T6) and the "failure ≠ waste" requirement (AX-T1) are sound
investigation-record practice.

The honest critique, identical in shape to EPCL's: **TRAIL's operational value
lives in its derived layer — the frontier — and that layer is computed, not
described.** A reader could assume one ontology enforces "don't retry dead
strategies"; it does not, because that requires aggregating the trial history and
recomputing viability. Ship TRAIL as a layered standard — OWL 2 DL schema
(`trail.ttl`) + SHACL shapes for ordering, closure, and frontier-consistency +
code for frontier *computation* and isomorphism detection — and fix the three
defects in §7. The frontier recomputation (RULE FR-4, "after each new trial") is
naturally an application-level reduce over the trial set, with SHACL validating
the result and OWL typing the parts.

---

## 9. References

- TRAIL — Trial Record & Insight Language, v0.1.0 (source document).
- EPCL — Epistemic Problem Classification Language, v1.1.0, 2025-02-24 (the imported ontology).
- OWL 2 Structural Specification and Functional-Style Syntax (2nd ed.), W3C Recommendation, 2012-12-11. `owl:imports`, property chains (`owl:propertyChainAxiom`), datatype map: <https://www.w3.org/TR/owl2-syntax/>.
- OWL 2 Quick Reference — built-in datatypes (note: `xsd:dateTime` is included; `xsd:duration`, `xsd:date`, `xsd:gYear` are NOT): <https://www.w3.org/TR/owl2-quick-reference/#Built-in_Datatypes_and_Facets>.
- SHACL (Shapes Constraint Language), W3C Recommendation, 2017-07-20: <https://www.w3.org/TR/shacl/>.
- SWRL (Semantic Web Rule Language), W3C Member Submission, 2004-05-21: <https://www.w3.org/Submission/SWRL/>.
- Tooling: rdflib 7.6.0, owlready2 (HermiT), pySHACL — run 2026-06-06.
