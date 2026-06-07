---
title: "EPCL → OWL 2 Mapping — Design Notes and Expressivity Analysis"
version: "1.1.0-owl-draft"
date: 2026-06-06
source_spec: "EPCL v1.1.0, 2025-02-24 (supplied document)"
artifact: "epcl.ttl (OWL 2 DL, Turtle serialization)"
disclaimer: >
  No information in this document should be taken for granted. Any statement
  or premise not backed by a real logical definition or a verifiable reference
  may be invalid, erroneous, or a hallucination. The IRI namespace
  https://w3id.org/epcl# is a PROPOSED placeholder, not a registered or
  official namespace. The ontology is a PROPOSED mapping of a PROPOSED spec;
  its validity depends on correct implementation, not on this document's
  authority. Claims marked "verified" were checked with the HermiT reasoner
  (via owlready2) or the pySHACL engine on the dates noted; claims not so
  marked are design assertions and should be independently confirmed.
---

# EPCL → OWL 2 Mapping

## 1. Scope and the central finding

EPCL is two things at once. About half of it is a **controlled vocabulary
with structural constraints** — fixed term sets, mutual exclusivity, required
fields, type hierarchies. The other half is a **procedural validation
language** — counting, arithmetic (confidence = N_sat / N_crit), state-machine
transitions, completeness checks ("ALL clauses checked"), and string-content
rules.

OWL 2 DL is an excellent fit for the first half and a poor fit for the second.
This is not a defect in EPCL; it is a statement about tool boundaries. OWL is
an **open-world inference** language; EPCL's rule layer is **closed-world
validation**. The honest mapping is therefore **partial and layered**:

| Layer | Mechanism | What it covers |
|---|---|---|
| Taxonomy + structure | **OWL 2 DL** (`epcl.ttl`) | Vocabularies, disjointness, required fields, verdict-critical classification, contradiction cases of the verdict rules |
| Validation + counting | **SHACL** (recommended) | Confidence arithmetic, completeness/closure, content checks, "exactly one applies" closure |
| Derivation + transitions | **SWRL or code** (recommended) | Parameter-range subsumption (AX-7), confidence as a *derived* value, transition-history enforcement |

Anyone who expects a single OWL file to *enforce* all of EPCL will be
misled. The split above is the deliverable's main result.

---

## 2. Object model

The "runtime" individuals are analyses, claims, clauses, verdicts, evidence
items, and provenance blocks. The five-plus EPCL term sets are **controlled
value sets**, modeled as enumerated classes whose members are named
individuals.

```
Analysis ──hasClause──▶      Clause ──hasClauseType──▶   ClauseType   {CL:UNV,EXT,POST,INV,PRE}
         ──hasDecompositionStep▶ (⊑ Claim)              ──hasClauseStatus▶ ClauseStatus {CS:SAT,VIO,UCK,UPV}
         ──hasVerdict──▶     Verdict ──hasVerdictType──▶ VerdictType  {V:SOL,RUV,IMP,ENC,OPN,UNA}
                                     ──hasProvenance──▶  Provenance ──hasProvenanceType▶ ProvenanceType
Claim ──hasEpistemicStatus──▶ EpistemicStatus {VRF,RCL,ASR,DRV,CNJ,UNK,OPN,RFT}
      ──hasMethod──▶          Method {BY_PROOF,BY_COMPUTATION,BY_ENUMERATION}
      ──hasEvidence──▶        EvidenceItem ──hasEvidenceType──▶ EvidenceType (9 terms)
```

---

## 3. Term-by-term mapping

### 3.1 Vocabularies (§3, §4, §5.2, §6.1, §6.2, §7.1)

| EPCL construct | OWL construct |
|---|---|
| Each term set (8 statuses, 9 evidence types, 6 verdicts, 5 clause types, 4 clause statuses, methods, provenance types) | `owl:Class` defined by `owl:oneOf` over `owl:NamedIndividual` members |
| "Mutually exclusive" (statuses, verdicts, clause statuses) | `owl:AllDifferent` over members + the value-set classes declared `owl:AllDisjointClasses` |
| "Exactly one applies to any claim" | `owl:FunctionalProperty` on the linking property + an existential restriction (`someValuesFrom`) on the domain class ⇒ exactly 1 |
| `skos:notation` preserves original codes | `"E:PRF"`, `"CL:UNV"`, etc., retained as annotations |
| Evidence strength tiers (§4) | `epcl:strengthRank` (5=Strongest … 0=None) **and** a defined class `epcl:VerificationGradeEvidence` (the ≥ Medium subset) |
| Clause priority (§6.1) | `epcl:priorityRank` (1=highest … 5=lowest) |

### 3.2 Axioms (§2)

| Axiom | OWL treatment | Verified? |
|---|---|---|
| AX-1/AX-2 (UNABLE ≠ IMPOSSIBLE; no-record ≠ no-existence) | Not a constraint — a usage discipline. No OWL counterpart; these forbid *inferences a careless agent draws*, which OWL simply never draws on its own. | n/a |
| AX-3 (IMPOSSIBLE needs full theorem provenance) | `V:IMP` verdict ⊑ `∃hasProvenance.ImpossibilityProvenance`, where the latter requires `type=THEOREM` + name + authors + year + statement (`minCardinality 1` each) | partial (see §5) |
| AX-4 (SOLVED needs all verdict-critical clauses SAT) | `allValuesFrom` over `hasClause`: every verdict-critical clause must be `SatisfiedClause`. **Catches contradictions, not omissions** | yes — HermiT, T3 |
| AX-5 (confidence is derived) | **Not expressible.** OWL bounds confidence to `[0,1]` via the `epcl:UnitInterval` datatype but cannot compute it | SHACL instead (§6) |
| AX-6 (no opinion words) | Lexical rule on output text — outside any ontology | n/a |
| AX-7 (upgrade needs entailment / parameter subsumption) | **Not expressible** — interval subsumption is arithmetic | SWRL/code (§6) |

### 3.3 Verdict and clause rules (§5, §6)

| Rule | OWL treatment | Verified? |
|---|---|---|
| §5.1 verdict-critical = {POST, EXT, UNV} | **Defined class** `VerdictCriticalClause ≡ Clause ⊓ ∃hasClauseType.{CL_POST,CL_EXT,CL_UNV}`. A reasoner *classifies* clauses automatically | yes — HermiT, T2 |
| RULE V-1/C-2 (CS:VIO ⇒ V:SOL invalid) | Subsumed by the AX-4 axiom: a violated verdict-critical clause is not a `SatisfiedClause`, so a `V:SOL` analysis containing it is **inconsistent** | yes — HermiT, T3 |
| RULE V-3 / P-1 (IMPOSSIBLE provenance) | `ImpossibilityProvenance` defined class (§3.2 AX-3) | partial |
| RULE V-9 / VU-2 (V:ENC needs covering existence proof) | Only the *weaker* part is in OWL: `V:ENC` ⊑ `∃hasProvenance` to a THEOREM/CONSTRUCTION block. **Parameter coverage is not checked** | SWRL/code |
| RULE E-1 (VRF needs evidence ≥ Medium) | `VRF` claim ⊑ `∃hasEvidence.(EvidenceItem ⊓ ∃hasEvidenceType.VerificationGradeEvidence)` | partial (OWA — see §5) |
| RULE S-1 (VRF needs a method) | `VRF` claim ⊑ `∃hasMethod.Method` | partial (OWA) |
| §6.1 priority tie-break rule | `priorityRank` data values present; the *selection* ("pick highest priority") is procedural | data only |
| RULE C-6 (clauses immutable) | Process/governance rule — no static-ontology counterpart | n/a |

### 3.4 Transitions (§3.3 / §3.4)

The valid transitions are asserted as `epcl:validTransitionTo` triples between
status individuals (e.g. `UNK validTransitionTo RCL, OPN, CNJ`). This is a
**declarative graph of which transitions are legal**. OWL does **not** enforce
that an actual claim's history follows only legal transitions, because OWL has
no notion of temporal state change. Enforcing a claim's trajectory is a job for
SHACL (over a modeled history) or application code.

---

## 4. Design decisions (and the alternatives rejected)

**D1 — Enumerated individuals, not a value partition.** EPCL term sets could be
modeled as disjoint *subclasses* (the W3C "value partition" pattern) instead of
*individuals*. Individuals were chosen because EPCL terms are codes a claim
*points at*, not types that have their own instances. The subclass alternative
is viable and would let you attach further subclasses later; it costs more
axioms and invites accidental punning. Either is defensible; the choice is
documented so it can be revisited.

**D2 — Numeric thresholds re-expressed as enumerated classes.** "Evidence
strength ≥ Medium" (RULE E-1) cannot be a numeric comparison in OWL. It is
re-expressed as the defined class `VerificationGradeEvidence` (the five
qualifying terms). This lets a DL reasoner use the threshold while the numeric
`strengthRank` remains available for SHACL/SPARQL. This is the single most
useful translation trick in the mapping.

**D3 — Verdict-critical as a *defined* (not primitive) class.** Making it
`owl:equivalentClass` rather than a manual flag means the reasoner derives
membership. Verified: a `CL:POST` clause is auto-classified (T2).

**D4 — Constraints stated as the contradiction they forbid.** OWL validates by
inconsistency, not by error reports. AX-4 is encoded so that a `V:SOL` analysis
*containing* an unsatisfied verdict-critical clause becomes logically
inconsistent (T3). This is the correct idiom but it only fires on **explicitly
asserted** offending facts (see §5).

---

## 5. The open-world limit, demonstrated

This is the part most people get wrong about OWL. Under the **Open-World
Assumption (OWA)**, *absence of a fact is not falsity*. So OWL cannot, on its
own, flag "a required field is missing" — it assumes the field might exist
somewhere unstated.

Verified with HermiT:

- **T5** — a `VERIFIED` claim whose *only* stated evidence is heuristic
  (`E:HEU`) is **consistent**. The reasoner is free to posit additional,
  unstated verification-grade evidence to satisfy the RULE E-1 axiom.
- **T6** — the *same* claim, with the evidence set **closed** (`maxCardinality
  1` on `hasEvidence`), is **inconsistent**. Closing the world is exactly what
  was missing.

Implication: OWL catches *contradictions* (a field present with a forbidden
value) but not *omissions* (a field that should be present and isn't). EPCL's
"unchecked clause" discipline is largely about omissions. **For omission and
completeness checking, use SHACL**, which is closed-world by default.

---

## 6. What OWL cannot do — and the verified alternative

| EPCL feature | Why OWL can't | Recommended mechanism |
|---|---|---|
| Confidence derivation (§8.2, AX-5) | No arithmetic, no counting under OWA | **SHACL-SPARQL** (verified below) or SWRL `swrlb:divide` |
| "ALL verdict-critical clauses checked" completeness (AX-4) | Closure / negation-as-failure | **SHACL** with `sh:qualifiedValueShape` or SPARQL `COUNT` |
| Parameter-range subsumption (AX-7, VU-2) | Interval arithmetic | **Code** or SWRL with comparison built-ins |
| "future discovery" forbidden in V:IMP change-condition (V-4) | String/NLP constraint | **SHACL** `sh:pattern` (negative) or human review |
| E:CMP requires actual computed values (E-7, AP-11) | Content-presence, not structure | **SHACL** `sh:minLength`/pattern + human review |
| Transition-history legality (§3.3/§3.4) | No temporal semantics | **SHACL** over a modeled history, or code |

### 6.1 Verified SHACL example — confidence arithmetic

The confidence formula `N_sat / N_crit` was implemented as a SHACL-SPARQL
constraint and run with pySHACL (2026-06-06):

```sparql
SELECT $this ?stated WHERE {
  $this epcl:hasVerdict ?v . ?v epcl:derivedConfidence ?stated .
  { SELECT $this (COUNT(?c) AS ?ncrit)
           (SUM(IF(?st = epcl:CS_SAT, 1, 0)) AS ?nsat) WHERE {
      $this epcl:hasClause ?c . ?c epcl:hasClauseType ?ct .
      FILTER(?ct IN (epcl:CL_POST, epcl:CL_EXT, epcl:CL_UNV))
      ?c epcl:hasClauseStatus ?st .
    } GROUP BY $this }
  BIND(xsd:decimal(?nsat) / xsd:decimal(?ncrit) AS ?computed)
  BIND(ABS(?stated - ?computed) AS ?diff)
  FILTER(?diff > 0.0001)   # tolerance: see note
}
```

Results on an analysis with 2 of 3 verdict-critical clauses satisfied:

- stated `0.6667` → **conforms** (matches 2/3).
- stated `0.95` (a fabricated "decorative" number, EPCL AP-5) → **violation**,
  correctly flagged.

**Note (a real subtlety):** an earlier version used exact equality
(`?stated != ?computed`) and wrongly failed the correct case, because `2/3` has
no exact `xsd:decimal` form. Confidence checks of this kind **must use a
numeric tolerance**, not exact equality. This belongs in any production EPCL
validator.

---

## 7. OWL profile, reasoner, and a defect found

**Profile.** The ontology is **OWL 2 DL**, and is *not* in the tractable EL/QL/RL
profiles, because it uses multi-member nominals (`owl:oneOf` over several
individuals), universal restrictions (`allValuesFrom`), and qualified
cardinalities. Reasoners that handle it: HermiT, Pellet/Openllet, FaCT++.
Scalability of EL/QL/RL is therefore *not* available; for large instance data,
move instance-level checking to SHACL and keep OWL for the schema.

**Defect found during validation (and fixed).** The first draft typed provenance
years as `xsd:gYear`. HermiT rejected the ontology: `xsd:gYear` is **not in the
OWL 2 datatype map**, so it is not valid OWL 2 DL. This is a known trap — W3C's
own Time Ontology has been flagged for the same issue. Fixed to `xsd:integer`.
The lesson generalizes: validate against a real reasoner; the datatype map is
narrower than full XSD.

**Verification summary (2026-06-06):**

| Test | Result |
|---|---|
| Turtle parses (rdflib 7.6.0) | 737 triples, OK |
| Base ontology consistent (HermiT) | yes |
| `CL:POST` clause ⇒ `VerdictCriticalClause` | inferred |
| `V:SOL` + unchecked verdict-critical clause | inconsistent (as intended) |
| `V:SOL` + satisfied verdict-critical clause | consistent |
| OWA limit (VRF + lone heuristic evidence) | consistent (open) / inconsistent when closed |
| SHACL confidence constraint (pySHACL) | correct value conforms; fabricated value flagged |

---

## 8. How to reproduce

```bash
pip install rdflib owlready2 pyshacl --break-system-packages
# syntax + consistency + inference tests (needs a Java runtime for HermiT):
python3 reason_test.py
# SHACL confidence-derivation test:
python3 shacl_test.py
```

---

## 9. Assessment of the source spec (unbiased, per request)

EPCL is internally coherent and unusually disciplined about the
unable/impossible and recall/existence distinctions, which are exactly the
errors automated reasoners and language models make. The v1.1 fixes (UNK→CNJ,
the clause-priority rule, E:CMP requiring real values, parameter-range
coverage) close genuine holes from v1.0.

The honest critique surfaced by formalization: **EPCL's normative force lives in
its rule layer, and that layer is procedural, not descriptive.** A reader could
mistake the spec for something a single ontology enforces. It is not. The
recommendation is to ship EPCL as a **two-file standard** — an OWL 2 DL schema
(this `epcl.ttl`) plus a SHACL shapes file for the counting, closure, and
content rules — and to treat confidence and parameter-subsumption as **computed,
code-level** obligations. Splitting it this way also makes each obligation
testable in isolation, as demonstrated above.

---

## 10. References

- EPCL — Epistemic Problem Classification Language, v1.1.0, 2025-02-24 (source document).
- OWL 2 Structural Specification and Functional-Style Syntax (2nd ed.), W3C Recommendation, 2012-12-11. Datatype map: <https://www.w3.org/TR/owl2-syntax/#Datatype_Maps>.
- OWL 2 Profiles (EL/QL/RL), W3C Recommendation, 2012-12-11: <https://www.w3.org/TR/owl2-profiles/>.
- OWL 2 Quick Reference — built-in datatypes and facets: <https://www.w3.org/TR/owl2-quick-reference/#Built-in_Datatypes_and_Facets>.
- SHACL (Shapes Constraint Language), W3C Recommendation, 2017-07-20: <https://www.w3.org/TR/shacl/>.
- SWRL (Semantic Web Rule Language), W3C Member Submission, 2004-05-21: <https://www.w3.org/Submission/SWRL/>.
- "Representing Specified Values in OWL: value partitions and value sets," W3C Working Group Note, 2005: <https://www.w3.org/TR/swbp-specified-values/>.
- Tooling used: rdflib 7.6.0, owlready2 (HermiT), pySHACL — run 2026-06-06.
