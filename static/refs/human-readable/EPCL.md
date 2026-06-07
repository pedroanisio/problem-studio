---
title: "EPCL — Epistemic Problem Classification Language"
version: "1.1.0"
status: DRAFT
date: 2025-02-24
changelog:
  - version: "1.1.0"
    date: 2025-02-24
    fixes:
      - "FIX-1: CL:UNV added to verdict-critical clause set (§5, §6, §8.2)"
      - "FIX-2: UNK → CNJ transition added to §3.3"
      - "FIX-3: Clause type priority rule added to §6.1"
      - "FIX-4: AP-11 (described computation ≠ performed computation) added to §10"
      - "FIX-5: EXISTENCE_UPGRADE validator rule requires parameter coverage, not keyword match (§5.4 NEW)"
  - version: "1.0.0"
    date: 2025-02-24
    note: "Initial release"
disclaimer: >
  No information in this document should be taken for granted.
  Any statement or premise not backed by a real logical definition
  or verifiable reference may be invalid, erroneous, or a hallucination.
  This DSL is a PROPOSED standard, not an established one.
  Terms are defined operationally — their validity depends on
  correct implementation, not on this document's authority.
---

# EPCL — Epistemic Problem Classification Language

## 1. Purpose

EPCL is a controlled phraseology for classifying problems and
communicating epistemic status of claims. It eliminates ambiguity
between agents (human or AI) analyzing mathematical, logical, or
computational problems.

**Design principle:** Every term has exactly ONE meaning.
If a term could mean two things, it is split into two terms.
If two terms could mean the same thing, one is eliminated.

**Modeled on:** ICAO Doc 9432 (Radiotelephony Procedures),
where standardized phraseology prevents fatal miscommunication
between pilots and controllers.

---

## 2. Core Axioms

These axioms are NON-NEGOTIABLE. Violating them invalidates output.

```
AX-1  UNABLE ≠ IMPOSSIBLE
      "I cannot do X" does not entail "X cannot be done"

AX-2  NEGATIVE_RECALL ≠ NEGATIVE_EXISTENCE
      "I have no record of X" does not entail "X does not exist"

AX-3  IMPOSSIBILITY_REQUIRES_PROOF
      The term IMPOSSIBLE may only be used with an accompanying
      PROVENANCE block containing theorem, authors, year, statement

AX-4  SOLVED_REQUIRES_VERIFICATION
      The term SOLVED may only be used when ALL verdict-critical
      clauses (CL:POST, CL:EXT, CL:UNV) have status SATISFIED
      with non-empty EVIDENCE

AX-5  CONFIDENCE_IS_DERIVED
      Confidence values must be computable from clause statuses,
      never generated as independent tokens

AX-6  OPINION_IS_NOT_A_TERM
      Words like "likely", "probably", "seems", "appears" are
      NOT valid EPCL terms. Replace with the appropriate
      epistemic status + confidence derivation

AX-7  UPGRADE_REQUIRES_ENTAILMENT                          [NEW v1.1]
      Validator-induced verdict upgrades (e.g., V:OPN → V:ENC)
      require that the referenced proof's parameter range
      SUBSUMES the problem's parameter range. Keyword presence
      is not entailment.
```

---

## 3. Epistemic Status Terms

Mutually exclusive — exactly one applies to any claim.

### 3.1 Status Vocabulary

| Term | Code | Definition | Required Fields |
|------|------|------------|-----------------|
| **VERIFIED** | `VRF` | Checked and confirmed by proof or computation | `EVIDENCE`, `METHOD` |
| **RECALLED** | `RCL` | Retrieved from memory/training data, not independently checked | `SOURCE_HINT` |
| **ASSERTED** | `ASR` | Claimed by the problem statement or an external agent | `ASSERTER` |
| **DERIVED** | `DRV` | Follows logically from VRF, ASR, or DRV claims | `DERIVATION_CHAIN` |
| **CONJECTURED** | `CNJ` | Believed true based on pattern/heuristic, no proof | `BASIS` |
| **UNKNOWN** | `UNK` | No information available to this agent | *(none)* |
| **OPEN** | `OPN` | Known to be unresolved in the relevant field | `REFERENCE` |
| **REFUTED** | `RFT` | Evidence exists AGAINST this claim | `COUNTER_EVIDENCE` |

### 3.2 Usage Rules

```
RULE S-1: A claim with status VRF must have METHOD ∈ {BY_PROOF, BY_COMPUTATION, BY_ENUMERATION}
RULE S-2: A claim with status RCL must NOT be used as evidence for another claim's VRF status
RULE S-3: Status UNK is ALWAYS valid. It is never wrong to say UNKNOWN.
RULE S-4: Status OPN requires at least one REFERENCE to a survey, paper, or known conjecture
RULE S-5: Transitioning from UNK → VRF requires passing through an explicit verification step
RULE S-6: RCL may be upgraded to VRF only by independent verification, never by repetition
```

### 3.3 Status Transitions (Valid)

```
UNK → RCL    (agent recalls something)
UNK → OPN    (agent identifies this as a known open problem)
UNK → CNJ    (agent forms a conjecture from ignorance)       [NEW v1.1 — FIX-2]
RCL → VRF    (agent independently verifies the recall)
RCL → RFT    (verification fails — recall was wrong)
CNJ → VRF    (conjecture is proved)
CNJ → RFT    (conjecture is disproved)
ASR → VRF    (assertion is independently verified)
ASR → RFT    (assertion is shown false)
OPN → VRF    (open problem is solved — major event)
```

### 3.4 INVALID Transitions

```
UNK → VRF    ✗ Cannot jump from unknown to verified without intermediate step
RCL → RCL    ✗ Recalling the same thing twice does not increase confidence
RFT → VRF    ✗ Once refuted, cannot be verified without NEW evidence (use NEW_CLAIM)
VRF → RCL    ✗ Verified status cannot be downgraded to recall (would lose evidence)
```

---

## 4. Evidence Quality Terms

| Term | Code | Definition | Strength |
|------|------|------------|----------|
| **BY_PROOF** | `E:PRF` | Formal mathematical proof provided or cited | Strongest |
| **BY_COMPUTATION** | `E:CMP` | Computed/simulated and result matches claim | Strong |
| **BY_ENUMERATION** | `E:ENM` | All cases checked exhaustively | Strong |
| **BY_REFERENCE** | `E:REF` | Published source cited with full provenance | Medium-Strong |
| **BY_DERIVATION** | `E:DRV` | Follows from chain of verified premises | Medium |
| **BY_RECALL** | `E:RCL` | Retrieved from training data / memory | Weak |
| **BY_HEURISTIC** | `E:HEU` | Pattern recognition, intuition, analogy | Weak |
| **BY_AUTHORITY** | `E:AUT` | Claimed by a trusted source without proof | Weak |
| **NO_EVIDENCE** | `E:NIL` | No supporting evidence | None |

### 4.1 Evidence Composition Rules

```
RULE E-1: VRF status requires evidence strength ≥ Medium (E:PRF, E:CMP, E:ENM, E:REF, E:DRV)
RULE E-2: E:RCL alone is NEVER sufficient for VRF status
RULE E-3: E:HEU may support CNJ status but never VRF
RULE E-4: E:REF must include {author, year, title} minimum — "well-known" is NOT a reference
RULE E-5: E:DRV must list the premise claim IDs and the inference rule used
RULE E-6: Multiple E:RCL do not combine into E:REF — quantity of recall ≠ quality of evidence
RULE E-7: E:CMP requires actual computed values in the evidence description.   [NEW v1.1 — FIX-4]
          A description of a computation that COULD be performed, without
          presenting the results, is E:HEU at best, not E:CMP.
```

---

## 5. Verdict Terms

### 5.1 Verdict-Critical Clauses                            [UPDATED v1.1 — FIX-1]

The following clause types are **verdict-critical** — they must ALL
be `CS:SAT` for `V:SOL` to be issued, and any `CS:UCK` or `CS:UPV`
among them forces a downgrade to `V:RUV`:

- `CL:POST` — postconditions
- `CL:EXT` — existential claims
- `CL:UNV` — universal claims                              [NEW v1.1 — FIX-1]

Rationale: A universal clause ("must hold for ALL instances") is
functionally a postcondition over a quantified domain. Leaving it
unchecked is as fatal to a solution claim as an unchecked postcondition.

`CL:PRE` and `CL:INV` are NOT verdict-critical — preconditions are
checked before analysis begins, and invariants constrain the process
rather than the output.

### 5.2 Verdict Vocabulary

| Verdict | Code | Definition | Required |
|---------|------|------------|----------|
| **SOLVED** | `V:SOL` | Solution constructed AND all verdict-critical clauses SATISFIED | All clause checks |
| **RECALLED_UNVERIFIED** | `V:RUV` | Solution recalled but ≥1 verdict-critical clause UNCHECKED | Unchecked list |
| **IMPOSSIBLE** | `V:IMP` | Proved impossible by cited theorem | `PROVENANCE` block |
| **EXISTS_NO_CONSTRUCTION** | `V:ENC` | Existence proved for problem's parameters, no explicit object | Existence proof ref |
| **OPEN** | `V:OPN` | Problem is unresolved in mathematics | ≥1 reference |
| **UNABLE** | `V:UNA` | Agent cannot determine status | *(none — always valid)* |

### 5.3 Verdict Rules

```
RULE V-1: V:SOL requires ALL verdict-critical clauses at CS:SAT     [UPDATED v1.1]
RULE V-2: V:SOL requires verification_method ∈ {E:PRF, E:CMP, E:ENM, E:REF}
RULE V-3: V:IMP requires PROVENANCE = {theorem_name, authors, year, formal_statement, application}
RULE V-4: V:IMP is IRREFUTABLE — if what_would_change mentions "future discovery", verdict is WRONG
RULE V-5: V:RUV is ALWAYS preferred over V:SOL when any verdict-critical clause is unchecked [UPDATED]
RULE V-6: V:UNA is ALWAYS valid and ALWAYS honest. It is never an error.
RULE V-7: V:OPN requires evidence that the problem is recognized as open (not just unknown to agent)
RULE V-8: V:UNA (agent state) vs V:OPN (field state) — do not conflate
RULE V-9: V:ENC requires the existence proof to COVER the problem's parameter range.  [NEW v1.1 — FIX-5]
          An existence proof for "sufficiently large n" does NOT cover a problem
          with bounded n, unless the bound is shown to be within the proof's range.
```

### 5.4 Verdict Upgrade / Downgrade Rules                   [NEW v1.1 — FIX-5]

Validator-induced verdict changes must satisfy:

```
RULE VU-1: DOWNGRADE is always safe (V:SOL → V:RUV, V:IMP → V:OPN, etc.)
           Downgrades require only structural evidence (missing proof, unchecked clauses).

RULE VU-2: UPGRADE requires ENTAILMENT, not keyword matching (AX-7).
           Specifically, upgrading V:OPN → V:ENC requires ALL of:
           (a) An existence proof is cited in PROVENANCE or BOUNDARY.known
           (b) The proof's stated parameter range SUBSUMES the problem's parameters
           (c) The proof's verified field is true, OR the proof is independently
               confirmable from the PROVENANCE source
           (d) No entry in BOUNDARY.open contradicts the existence claim for
               the specific parameters in question

           If ANY of (a)-(d) fails, the upgrade is BLOCKED and V:OPN stands.

RULE VU-3: When a validator upgrade is blocked, the verdict remains at its
           pre-upgrade value. The validator MUST log the blocked upgrade
           with reason for audit.

RULE VU-4: A validator must NEVER increase confidence above the derived
           formula value. Confidence is derived (AX-5), not assigned.
```

### 5.5 Verdict Decision Tree

```
START
  │
  ├─ Can you construct a solution object?
  │   ├─ YES → Are ALL verdict-critical clauses CS:SAT?     [UPDATED v1.1]
  │   │         ├─ YES → V:SOL
  │   │         └─ NO  → V:RUV (list unchecked clauses)
  │   └─ NO  → Continue
  │
  ├─ Can you cite a theorem proving impossibility?
  │   ├─ YES → Does it match EXACT parameters? (IMPOSSIBILITY GATE)
  │   │         ├─ YES → Is your analysis internally consistent?
  │   │         │         ├─ YES → V:IMP + PROVENANCE
  │   │         │         └─ NO  → CONTRADICTION — resolve before proceeding
  │   │         └─ NO  → V:UNA or V:OPN (theorem doesn't apply)
  │   └─ NO  → Continue
  │
  ├─ Is there an existence proof COVERING the problem's parameters? [UPDATED v1.1]
  │   ├─ YES → V:ENC + cite existence proof
  │   └─ NO  → Continue
  │
  ├─ Is this a RECOGNIZED open problem in the literature?
  │   ├─ YES → V:OPN + cite references
  │   └─ NO  → Continue
  │
  └─ None of the above?
      └─ V:UNA (honest uncertainty)
```

---

## 6. Clause Terms

### 6.1 Clause Types

| Type | Code | Definition | Role | Priority |
|------|------|------------|------|----------|
| **UNIVERSAL** | `CL:UNV` | Must hold for all instances | Generality | 1 (highest) |
| **EXISTENTIAL** | `CL:EXT` | Asserts something exists | Existence | 2 |
| **POSTCONDITION** | `CL:POST` | Must hold for a solution to be valid | Contract | 3 |
| **INVARIANT** | `CL:INV` | Must hold throughout a process | Constraint | 4 |
| **PRECONDITION** | `CL:PRE` | Must hold for problem to be well-posed | Gate | 5 (lowest) |

**Priority Rule (NEW v1.1 — FIX-3):** When a clause fits multiple types,
assign the type with the HIGHEST priority (lowest number). Rationale:
more specific quantifier structure takes precedence. A clause that says
"for all x, P(x) must hold of the solution" is `CL:UNV`, not `CL:POST`,
because the universal quantifier is the dominant logical structure.

### 6.2 Clause Status

| Status | Code | Definition |
|--------|------|------------|
| **SATISFIED** | `CS:SAT` | Checked, holds. Evidence provided. |
| **VIOLATED** | `CS:VIO` | Checked, FAILS. Counter-evidence provided. |
| **UNCHECKED** | `CS:UCK` | Not examined. Reason stated. |
| **UNPROVABLE** | `CS:UPV` | Cannot be mechanically checked. Reason stated. |

### 6.3 Clause Rules

```
RULE C-1: Every verdict-critical clause must be checked before V:SOL  [UPDATED v1.1]
RULE C-2: CS:VIO on ANY clause → V:SOL is INVALID
RULE C-3: CS:UCK on ANY verdict-critical clause → verdict must be V:RUV at best [UPDATED]
RULE C-4: CS:UPV must include explanation of WHY it cannot be checked
RULE C-5: A clause marked CS:SAT must have EVIDENCE with strength ≥ Medium
RULE C-6: Clauses are IMMUTABLE after formal_assertion is emitted
```

---

## 7. Provenance Terms

### 7.1 Provenance Block Structure

```
PROVENANCE {
  type:             THEOREM | CONSTRUCTION | ALGORITHM | CONJECTURE | SURVEY
  name:             <string>           — the named result
  authors:          <string>           — who proved/published it
  year:             <integer>          — when
  source:           <string>           — journal, arXiv ID, book, or URL
  statement:        <string>           — the FORMAL claim
  parameter_range:  <string>           — WHAT parameters the result covers  [NEW v1.1]
  applies_because:  <string>           — how it connects to the current problem
  verified:         <boolean>          — did the agent verify the citation is accurate?
}
```

### 7.2 Provenance Rules

```
RULE P-1: V:IMP requires PROVENANCE with type=THEOREM and ALL fields non-empty
RULE P-2: V:ENC requires PROVENANCE with type ∈ {THEOREM, CONSTRUCTION}
RULE P-3: "Well-known" is NOT a provenance. "Folklore" is NOT a provenance.
RULE P-4: If verified=false, the provenance is RECALLED and subject to RULE S-2
RULE P-5: Self-referential provenance is INVALID ("I just proved it" without showing proof)
RULE P-6: A hallucinated provenance (fake paper, wrong author, wrong theorem) is a CRITICAL FAULT
RULE P-7: A single PROVENANCE entry must reference a single work.            [NEW v1.1]
          Multiple authors from different decades/papers must be separate entries.
RULE P-8: parameter_range must be stated explicitly. "Sufficiently large"    [NEW v1.1]
          is valid only if the threshold is quantified or the problem's
          parameters are known to exceed it.
```

---

## 8. Communication Protocol

### 8.1 Mandatory Output Sequence

```
PHASE 0: ASSERTION
  └─ Problem restatement + formal clauses
     (The contract — everything references this)

PHASE 1: BOUNDARY
  └─ KNOWN [VRF facts] / OPEN [recognized open problems] /
     MISCONCEPTION [common errors] / THEOREM [relevant named results]

PHASE 2: DECOMPOSITION
  └─ Numbered steps, each with STATUS from §3.1
     and EVIDENCE_TYPE from §4

PHASE 3: CLAUSE_CHECK
  └─ For EACH clause from PHASE 0:
     clause_id + STATUS from §6.2 + EVIDENCE

PHASE 4: VERDICT
  └─ One verdict from §5.2
     + CONFIDENCE (derived per AX-5)
     + PROVENANCE if V:IMP or V:ENC
     + CHANGE_CONDITION (what would alter verdict)

NOTE: Display order may differ from execution order.          [NEW v1.1]
Phases are always EXECUTED 0→1→2→3→4. Output may reorder
for readability (e.g., showing verdict first), but this is
presentation, not execution order.
```

### 8.2 Confidence Derivation (AX-5 Implementation)

```
Let:
  N_crit = number of verdict-critical clauses (CL:POST + CL:EXT + CL:UNV) [UPDATED v1.1]
  N_sat  = number with status CS:SAT
  N_vio  = number with status CS:VIO
  N_uck  = number with status CS:UCK
  N_upv  = number with status CS:UPV

For V:SOL:
  confidence = N_sat / N_crit
  (must be 1.0 — all satisfied — or verdict cannot be V:SOL)

For V:RUV:
  confidence = N_sat / N_crit
  (always < 1.0 since at least one is unchecked)

For V:IMP:
  confidence = 1.0 if PROVENANCE is complete and verified=true
  confidence = 0.7 if PROVENANCE is complete but verified=false (recalled)
  confidence = 0.0 if PROVENANCE is incomplete (RULE V-3 violated)

For V:ENC:
  confidence = 0.9 if existence proof is VRF AND covers parameter range  [UPDATED v1.1]
  confidence = 0.6 if existence proof is RCL AND covers parameter range
  confidence = 0.3 if existence proof exists but parameter coverage unclear [NEW v1.1]
  confidence = 0.0 if no existence proof covers parameter range

For V:OPN:
  confidence = min(0.95, 0.5 + 0.15 * N_references)
  (more references to openness → higher confidence it's truly open)

For V:UNA:
  confidence = 0.0 (by definition — agent has no basis for confidence)
```

---

## 9. Readback Protocol

### 9.1 Assertion Readback

```
ASSERTION FILED: [N] clauses ([M] verdict-critical, [K] preconditions) [UPDATED]
FULL EXPRESSION: [formal assertion]
READY FOR ANALYSIS
```

### 9.2 Verdict Readback

```
CLAUSE STATUS SUMMARY:
  [N_sat] SATISFIED / [N_vio] VIOLATED / [N_uck] UNCHECKED / [N_upv] UNPROVABLE
  (of [N_crit] verdict-critical clauses)                     [UPDATED]
DERIVED CONFIDENCE: [value] (formula: [show computation])
VERDICT: [code] — [full term]
PROVENANCE: [if applicable]
CHANGE_CONDITION: [what would alter this]
CONFIRM / REVISE
```

---

## 10. Anti-Patterns (NEVER DO)

| Anti-Pattern | Code | What Happens | Correct Alternative |
|---|---|---|---|
| Claiming IMPOSSIBLE without theorem | `AP-1` | False impossibility | Use V:UNA or V:OPN |
| Claiming SOLVED with unchecked clauses | `AP-2` | False solution | Use V:RUV |
| Saying "likely impossible" | `AP-3` | Opinion as analysis | Use V:UNA + CHANGE_CONDITION |
| "Well-known" as evidence | `AP-4` | Missing provenance | Cite specific source |
| Confidence from nowhere | `AP-5` | Decorative number | Derive from clause statuses |
| Recalling twice = verifying | `AP-6` | Repetition ≠ evidence | Independent verification required |
| Open-to-me = open-to-math | `AP-7` | Agent state ≠ field state | V:UNA (agent) vs V:OPN (field) |
| "The problem is unsolvable" | `AP-8` | Ambiguous | Specify: V:IMP (with proof) or V:UNA |
| Changing clauses mid-analysis | `AP-9` | Moving goalposts | Clauses immutable (RULE C-6) |
| Citing hallucinated papers | `AP-10` | Critical fault | Mark provenance verified=false if unsure |
| Describing a computation as performing it | `AP-11` | False evidence | E:CMP requires actual computed values (RULE E-7) [NEW v1.1 — FIX-4] |

---

## 11. Example Utterances

### 11.1 Correct EPCL

```
"Clause C3 status: CS:UCK.
 Reason: convergence rate requires asymptotic analysis
 of characteristic polynomial, which I have not performed.
 Evidence type: E:NIL."
```

```
"Verdict: V:RUV.
 Justification: Solution recalled from Beukers (1979) but
 clauses C3, C4, C5 remain CS:UCK.
 Derived confidence: 2/7 = 0.29.
 Change condition: independent computation of sequence terms
 and asymptotic analysis would upgrade to V:SOL."
```

```
"Verdict: V:OPN.
 This is a recognized open problem: existence of Apéry-like
 recurrences for ζ(5) individually.
 References: Zudilin (2001), Fischler (2004).
 Derived confidence: min(0.95, 0.5 + 0.15 * 2) = 0.80.
 Change condition: explicit construction of recurrence + proof
 of all postconditions, OR obstruction theorem."
```

### 11.2 INCORRECT (Anti-Patterns)

```
✗ "This is probably impossible."
  → AP-3: "probably" is not an EPCL term.

✗ "The solution is well-known."
  → AP-4: "well-known" is not evidence.

✗ "SOLVED with 95% confidence"
  [but C3 and C5 are unchecked]
  → AP-2 + AP-5: Cannot claim SOLVED with unchecked clauses.

✗ "IMPOSSIBLE — no construction is known for these parameters"
  → AP-1: Absence of known construction ≠ impossibility proof.

✗ "Step 6 evidence: E:CMP — test divisibility for small cases"
  [but no computed values are shown]
  → AP-11: Describing a computation is not performing it.      [NEW v1.1]
    Correct: E:HEU or E:NIL until actual values are produced.

✗ Validator upgrades V:OPN → V:ENC because "Keevash" mentioned
  [but Keevash's bounds require n >> 200]
  → RULE VU-2 violation: existence proof does not cover parameters. [NEW v1.1]
    Upgrade BLOCKED. V:OPN stands.
```

---

## 12. Glossary

| Term | Domain Analog | Meaning |
|------|---------------|---------|
| EPCL | ICAO phraseology | This controlled language |
| ASSERTION | Flight plan | The formal problem specification |
| CLAUSE | Waypoint | A single checkable condition |
| VERDICT | Clearance | The final determination |
| PROVENANCE | ATIS | Source and context for a claim |
| READBACK | Readback | Confirmation of critical terms |
| BOUNDARY | NOTAM | Known constraints and open issues |
| DECOMPOSITION | SID/STAR | Step-by-step approach route |
| CONFIDENCE | Fuel state | Derived quantity, not a guess |
| VERDICT-CRITICAL | Minimum fuel | Clauses that gate V:SOL |
| V:UNA | "UNABLE" | Honest inability — always valid |
| V:SOL | "CLEARED TO LAND" | Full verification complete |
| V:RUV | "HOLD" | Partial — awaiting verification |
| V:IMP | "CLOSED (by NOTAM)" | Proved impossible — with proof |
| V:ENC | "EXPECT DELAY" | Exists but can't reach it yet |
| V:OPN | "NO PUBLISHED APPROACH" | Field-level unknown |
| AP-* | AIRPROX report | Documented anti-pattern |

---

## 13. Versioning and Extension

EPCL is extensible:
- New clause types require a proposal with definition + rules + priority
- New verdict types require a decision tree update
- New evidence types require a strength ranking
- Anti-patterns are added as they are discovered in practice
- Version bumps: patch (new AP), minor (new terms/rules), major (axiom changes)

Current taxonomy sizes (v1.1.0):
- 8 epistemic statuses
- 9 evidence types
- 6 verdicts
- 5 clause types
- 4 clause statuses
- 7 axioms (+1 from v1.0)
- 11 anti-patterns (+1 from v1.0)

All terms are designed to be:
- **Unambiguous** — one term, one meaning
- **Honest** — V:UNA is never wrong
- **Verifiable** — rules can be checked mechanically
- **Composable** — terms combine predictably
- **Auditable** — every verdict has a derivation trail
