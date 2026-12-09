---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-04"
---

# Product Definition — FRAME Frontend

**Working Title:** FRAME (Formulate · Research · Attack · Merge · Evaluate) — **Frontend / Experience**
**Thesis:** The researcher-facing surface that makes structured claims, deduplication verdicts, evidence chains, and the five-phase lifecycle visible and actionable.

> **Scope.** This document defines the **frontend / user experience** only — the
> UI surfaces, dashboards, visualizations, user journeys, and product features.
> **It is out of scope for this repository, which is backend-only.** The
> server-side substrate it consumes (data model, dedup engine, API,
> RDF/SPARQL, scoring) is defined in
> [product-definition-frame-backend.md](./product-definition-frame-backend.md).
> Product-level vision and philosophy live in
> [product-definition-frame.md](./product-definition-frame.md).

---

## 1. User Experience (North Star)

> A researcher says: *"Time dilation occurs at high speeds."*
> FRAME responds: *"This is semantically equivalent to claim #4729 filed 3 months ago with 87% confidence. Would you like to:*
> - *Review the existing claim and add new evidence?*
> - *File this as a distinct variant (e.g., for a different domain)?*
> - *Merge your evidence with the existing claim?"*

Every UI surface below exists to deliver this experience: the researcher acts in
natural language and intent, and the system surfaces structure, duplicates,
provenance, and lifecycle without the researcher having to manage them by hand.

---

## 2. UI Surfaces (per capability)

### 2.1 Structured Assertion (Phase 1: Input)

**User files:** a claim or fact with metadata.

- A **claim filing form**: statement, kind, domain, confidence, source.
- On submit, the system runs the dedup pipeline (backend) and the UI renders the
  verdict: `ACCEPTED`, `DUPLICATE`, or `POTENTIAL DUPLICATE` with the matched
  claim, confidence, and reasoning.
- For a potential duplicate, the UI presents the review/merge/distinct-variant
  choice from the North Star dialogue.

### 2.2 Evidence Linking (Phase 2: Synthesis)

**User links:** works (papers, books, data) that support/refute/contextualize the claim.

**Visual result:** a claim now has a **citation graph**:
- Who asserted this? (agent)
- What evidence backs it? (works, quotations)
- What contradicts it? (disputes)
- What does it support/extend? (dependent claims)

### 2.3 Frontier Attack (Phase 3: Frontier)

**User identifies:** an unsolved problem this hypothesis addresses.

- An **"Identify frontier problem" modal**: the user articulates the unsolved
  problem; the UI links the supporting claims.
- A **finding tracker**: log test results (`supports` / `refutes` /
  `inconclusive`); the UI traces back to the hypothesis.

### 2.4 Closure (Phase 4: Closure)

**User shows:** how this approach improves on prior solutions.

- A **"How does this improve on prior work?" form**: prior approach + new
  approach + improvements, captured as `extends` / `improves` citations.
- A **comparison view**: parallel approaches to the same problem, with trade-offs
  and advantages highlighted.

### 2.5 Evaluation (Phase 5: Evaluation)

**System computes; UI displays:** the generativeness verdict.

```
VERDICT:
  ✓ Highly generative (90th percentile)
  → Recommend continued investment
  → Surface child hypotheses for investigation
  → Flag unresolved limitations for next researcher
```

---

## 3. User Journeys

### Journey 1: File a Claim (and Survive Dedup)

```
ACTOR: Researcher (human)
GOAL: Assert a finding from their lab

STEPS:
  1. Navigate to Problem #42 ("Effect of temperature on reaction rates")
  2. Click "New Claim"
  3. Fill form:
     - Statement: "At 50°C, the reaction rate increases by 15% vs. 25°C"
     - Kind: empirical
     - Confidence: high (we ran it 3 times)
     - Source: Our lab notes, 2024-06-01
  4. Click "File Claim"

BACKEND ACTIONS:
  ✓ Normalize statement
  ✓ Extract canonical form: "ReactionRate | temperature:50C | +15%_vs_25C"
  ✓ Compute hash: a1b2c3d4...
  ✓ Query DB: any existing claims with same hash in problem #42?
  ✓ Query OWL: any claims about ReactionRate with
                entity equivalences (e.g., "reaction speed" = "reaction rate")?
  ✓ Run SHACL: shape constraints pass?
  ✓ Result: UNIQUE → accept

RESPONSE TO USER:
  ✅ Claim #5857 filed successfully.

  Next steps:
  • Add evidence (link to paper, dataset, experiment log)
  • Link to related claims in this problem space
  • Mark lifecycle: (currently "asserted")

TIMELINE: ~500ms end-to-end
```

### Journey 2: Discover a Potential Duplicate (and Handle It)

```
ACTOR: AI system (LLM ingesting new research)
GOAL: File 100 claims from a new paper on Relativity

STEPS:
  (System auto-extracts 100 claims from source PDF)

  Claim #47: "Light travels at constant velocity c
             regardless of source motion."

BACKEND ACTIONS:
  ✓ Normalize: "light travels at constant velocity c
               regardless of source motion"
  ✓ Extract canonical: "Phenomenon:LightPropagation | velocity | constant_c"
  ✓ Hash: a1b2c3d4...
  ✓ Query: "Any claims in problem #1 (Relativity)
            with this hash?"
    → NO exact match found
  ✓ Query OWL: "Any claims about LightPropagation
                with entity equivalences?"
    → YES: claim #4521 is about "constancy of light"
    → Equivalence confidence: 0.94
  ✓ Run SHACL: hybrid validation with OWL inferences
    → VIOLATION: "Claim #47 is semantically equivalent to #4521
                   via OWL entity equivalence (LightPropagation ≡
                   ConstancyOfLight). Confidence 94%.
                   Requires human review."

RESPONSE TO SYSTEM:
  ⚠️ POTENTIAL DUPLICATE (needs human decision)

  Existing claim: #4521
    Statement: "The speed of light in vacuum is constant c,
               independent of source motion."
    Confidence: high
    Asserted by: Einstein (1905)
    Evidence count: 127

  New claim: (your input)
    Statement: "Light travels at constant velocity c
               regardless of source motion."
    Source: Smith et al. (2024)

  Recommendation: MERGE
    Rationale: Semantically identical postulates.
               Add new evidence (Smith et al.) to existing claim #4521.

  Options:
  □ Accept recommendation (merge to #4521)
  □ File as distinct variant (different domain context)
  □ Reject + explain why

TIMELINE: ~800ms (includes SHACL + OWL reasoning)
```

### Journey 3: Trace a Hypothesis Through Five Phases

```
ACTOR: Researcher
GOAL: Understand the lifecycle of a hypothesis

STEPS:
  1. Navigate to Hypothesis: "General Relativity solves
     the Mercury perihelion discrepancy"
  2. System displays:

PHASE 1 (INPUT):
  ✓ Postulates identified: 2
    - Equivalence principle (inertial = gravitational mass)
    - General covariance
  ✓ Prior work ingested: 47 sources
    - Newton (gravitational theory baseline)
    - Maxwell (electromagnetic foundation)
    - Lorentz (special relativity)

PHASE 2 (SYNTHESIS):
  ✓ Interpretations derived: 23 claims
    - Time dilation in strong fields
    - Space-time curvature
    - Light deflection (predicted)
  ✓ Novel concept combinations: 12
    - "curved space-time as mechanism for gravity"
    - "gravitational waves as curvature ripples"

PHASE 3 (FRONTIER):
  ✓ Frontier problems attacked: 5 unsolved problems
    - Mercury perihelion advance (SOLVED)
    - Light deflection in sunlight (SOLVED, 1919)
    - Gravitational redshift (SOLVED, 1925)
    - Cosmological structure (PARTIAL: expanding universe)
    - Quantum gravity (UNRESOLVED)

PHASE 4 (CLOSURE):
  ✓ Closure improvements: 3 known problems re-solved
    - Newtonian gravity recovered in weak-field limit
    - Electromagnetism unified (via covariance)
  ✓ Average improvement: +78% simpler, +45% more general

PHASE 5 (EVALUATION):
  ✓ Generativeness: HIGH (91st percentile)
  ✓ Child hypotheses spawned: 8
    - Friedman cosmology (expanding space)
    - Schwarzschild solutions (black holes)
    - Wheeler-DeWitt equation (quantum gravity attempt)
  ✓ Proven child hypotheses: 3
  ✓ Unresolved limitations: 2
    - Singularities remain undefined
    - Incompatible with quantum mechanics

  RECOMMENDATION: Continue investment.
                  Flag quantum gravity as next frontier.

TIMELINE: Displays in <100ms (all cached in SQL + RDF)
```

---

## 4. UI Layer in the Architecture

The frontend is the top layer of the system stack; everything beneath it is the
backend (see the backend document's §4).

```
┌─────────────────────────────────────────────────────┐
│ USER INTERFACE (React/Next.js)                      │
│ • File claims/facts                                 │
│ • Link evidence + citations                         │
│ • Browse five-phase lifecycle                       │
│ • Query via SPARQL (advanced users)                 │
└────────────┬────────────────────────────────────────┘
             │  (HTTP API → application layer)
             ▼
        [ backend stack ]
```

---

## 5. Five-Phase Cycle — Product Features

The UI features for each phase. The storage and queries behind them are in the
backend document (§5).

### 5.1 Input Phase (Accumulate Knowledge)

- Problem scoping UI
- Claim filing form (with dedup)
- Bibliography management (works)
- Source tracking (with reliability scores)

### 5.2 Synthesis Phase (Remix Concepts)

- **"Derive new interpretation" button** — user provides postulates + reasoning;
  the system checks whether the derivation traces back logically.
- **Citation graph visualization** — shows what extends what, what contradicts what.
- **Concept browser** — interactive exploration of related claims.

### 5.3 Frontier Phase (Attack Open Problems)

- **"Identify frontier problem" modal** — articulate the unsolved problem; link supporting claims.
- **Finding tracker** — log test results; trace back to hypothesis.
- **Dispute resolution UI** — two competing claims → collect evidence → vote on winner.

### 5.4 Closure Phase (Re-solve Known Problems)

- **"How does this improve on prior work?" form** — prior approach + new approach + improvements.
- **Comparison view** — parallel approaches, trade-offs, advantages.
- **Generalization tracker** — does this claim unify multiple prior theories?

### 5.5 Evaluation Phase (Assess Generativeness)

- **"Hypothesis Dashboard"**
  - Generativeness score (0–100)
  - Phase breakdown: input coverage, synthesis power, frontier expansion, closure improvement, compound rate
  - Top limitations (flagged by community)
  - Child hypotheses (ranked by validation rate)
- **"What's Unresolved?" panel**
  - Limitations (honest gaps)
  - Open disputes
  - Frontier problems still unsolved
- **"Next Researcher" brief**
  - Automated summary: what this hypothesis proved + disproved + left open
  - Recommendations for follow-up work

---

## 6. Frontend Roadmap

Frontend slices of the product roadmap. Backend milestones are tracked in the
backend document.

### Phase 0 (MVP)
- [ ] Five-phase dashboard (display only)

### Phase 2 (Reasoning Engine)
- [ ] SPARQL query UI (advanced users)

### Phase 3 (Hypothesis Lifecycle)
- [ ] Five-phase dashboard (interactive)
- [ ] Child hypothesis surfacing
- [ ] "Next Researcher" brief presentation

### Phase 4 (Scale & Polish)
- [ ] Multi-problem workspace
- [ ] Collaborative dispute resolution

---

## 7. Adoption Metrics (product-facing)

- Active problems: #
- Claims filed: #
- Verified facts: #
- Community contributors: #

---

**Related:** [Backend definition](./product-definition-frame-backend.md) ·
[Product overview & philosophy](./product-definition-frame.md)
