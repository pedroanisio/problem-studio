# Product Definition: Hypothesis-Driven Research Platform

**Working Title:** PALS (Problem-Assertion-Lifecycle System)  
**Thesis:** A research platform where every claim and fact is structured, deduplicated via RDF/OWL semantics, and traced through a five-phase hypothesis validation cycle.

---

## 1. Product Vision

### Problem

Researchers and AI systems generate claims and findings constantly, but:
- **Duplicates proliferate** — same insight articulated differently, never detected
- **Provenance is opaque** — who said what, when, with what confidence?
- **Validation is informal** — claims live in a state of limbo (asserted? proven? refuted?)
- **Relationships are invisible** — how does this finding relate to prior work?
- **Evidence is fragmented** — citations scattered, no structured trail

### Solution

PALS is a **structured research workspace** where:
1. **Every assertion is a first-class artifact** (claims, facts, findings)
2. **Deduplication is automatic and explainable** (SHACL + OWL + semantic hashing)
3. **Lifecycle is explicit** (asserted → assumed → proven → refuted → superseded)
4. **Evidence is traceable** (citations, quotations, experiments linked and queryable)
5. **Hypotheses drive exploration** (input → synthesis → frontier → closure → evaluation)

### User Experience (North Star)

> A researcher says: *"Time dilation occurs at high speeds."*  
> PALS responds: *"This is semantically equivalent to claim #4729 filed 3 months ago with 87% confidence. Would you like to:*  
> - *Review the existing claim and add new evidence?*  
> - *File this as a distinct variant (e.g., for a different domain)?*  
> - *Merge your evidence with the existing claim?"*

---

## 2. Core Capabilities

### 2.1 Structured Assertion (Phase 1: Input)

**User files:** A claim or fact with metadata

```
INPUT:
  Statement: "Mercury's perihelion advances 43 arc-seconds per century."
  Kind: empirical
  Domain: orbital mechanics
  Confidence: high
  Source: Einstein, 1920
  
→ SYSTEM PROCESSES:
  ✓ Normalizes statement (lowercase, trim, remove extra whitespace)
  ✓ Extracts canonical triple (subject–predicate–object)
  ✓ Computes semantic hash (SHA256 of canonical form)
  ✓ Checks against existing claims in problem space
  ✓ Applies OWL reasoning (entity/property equivalences)
  ✓ Validates with SHACL constraints
  ✓ Returns deduplication verdict

OUTPUT:
  IF exact match found → "DUPLICATE: Claim #4729 already exists"
  IF OWL equivalent → "POTENTIAL DUPLICATE: 
                       Claim #4729 is about Mercury (same entity)
                       with perihelion precession (equivalent property).
                       Confidence: 92%. Review required."
  IF unique → "ACCEPTED. Claim #5142 created. 
               Ready for synthesis and evidence linking."
```

**Database state:**
```typescript
claims {
  id: "claim-5142",
  statement: "Mercury's perihelion advances 43 arc-seconds per century.",
  kind: "empirical",
  canonicalForm: "Mercury | perihelionPrecession | 43.0_arcsecond_per_century",
  canonicalHashValue: "a1b2c3d4e5f6...",
  deduplicationConfidence: 1.0,
  deduplicatedAt: <timestamp>,
  lifecycleStatus: "asserted",
  version: 1,
}

deduplicationResults {
  id: "dedup-result-8392",
  sourceTable: "claims",
  sourceId: "claim-5142",
  targetId: null,
  matchType: "no_match",
  confidence: 1.0,
  checkedAt: <timestamp>,
  checkedByMethod: "hybrid_shacl",
  shaclViolation: false,
}
```

---

### 2.2 Evidence Linking (Phase 2: Synthesis)

**User links:** Works (papers, books, data) that support/refute/contextualize the claim

```
INPUT:
  Claim: #5142 (Mercury perihelion)
  Work: Einstein, "Relativity: The Special and General Theory" (1920)
  Citation kind: "confirms" (or "extends", "refutes", "uses-method-of", etc.)
  Quotation: "GR predicts the perihelion of Mercury advances by 43 seconds 
              of arc per century..."
  
→ SYSTEM STORES:
  citations {
    citingClaimId: "claim-5142",
    citedWorkId: "work-einstein-1920",
    citedQuotationId: "quotation-2847",
    kind: "confirms",
    rationale: "Einstein's 1920 exposition explicitly predicts the 
               Mercury advance value.",
  }
  
  evidence {
    claimId: "claim-5142",
    workId: "work-einstein-1920",
    quotationId: "quotation-2847",
    supports: true,
    kind: "citation",
  }
```

**Visual result:** Claim #5142 now has a **citation graph**:
- Who asserted this? (agent)
- What evidence backs it? (works, quotations)
- What contradicts it? (disputes)
- What does it support/extend? (dependent claims)

---

### 2.3 Frontier Attack (Phase 3: Frontier)

**User identifies:** An unsolved problem this hypothesis addresses

```
INPUT:
  Problem: "Why does Mercury's orbit precess faster than Newton predicts?"
  Hypothesis (claim): "General relativity accounts for the 43'' discrepancy."
  Frontier problem: "Can we empirically verify GR's light-deflection prediction?"
  
→ SYSTEM CREATES:
  findings {
    statement: "1919 solar eclipse: light deflection measured at 
                1.7 arc-seconds, matching GR prediction within error bars.",
    testsHypothesisId: "claim-relativity-postulate-1",
    outcome: "supports",
  }
```

**Query:** "What frontier problems does hypothesis X enable?"
```sparql
SELECT ?finding ?statement ?outcome
WHERE {
  ?finding ap:testsHypothesisId ?hypothesis ;
           ap:statement ?statement ;
           ap:outcome ?outcome .
}
```

---

### 2.4 Closure (Phase 4: Closure)

**User shows:** How this approach improves on prior solutions

```
INPUT:
  Prior work: Newton's law of gravitation
  New approach: General relativity
  Improvement: "Contains Newton as first-order approximation 
                in weak fields; explains Mercury and light-bending 
                without ad hoc corrections."
  
→ SYSTEM STORES:
  citations {
    citingClaimId: "claim-gr-postulate",
    citedWorkId: "work-newton-principia",
    kind: "extends",
    rationale: "GR reduces to Newton in weak-field, low-velocity limit.",
  }
```

**Query:** "What prior theories does this extend or improve?"
```sparql
SELECT ?citedWork ?kind ?rationale
WHERE {
  ?citation ap:citingClaimId ?claim ;
            ap:citedWorkId ?citedWork ;
            ap:kind ?kind ;
            ap:rationale ?rationale .
  FILTER (?kind IN ("extends", "improves", "unifies"))
}
```

---

### 2.5 Evaluation (Phase 5: Evaluation)

**System computes:** Generativeness score

```
GENERATIVENESS METRICS:

1. Input Coverage: Did this hypothesis filter knowledge productively?
   - Claims filed with this hypothesis: 47
   - Median confidence: 0.87
   
2. Synthesis Power: Did it enable novel combinations?
   - Novel concept combinations derived: 12
   - Interpretations (claims deriving from postulates): 23
   
3. Frontier Expansion: Did it unlock unsolved problems?
   - New frontier problems identified: 5
   - Frontier problems solved: 2
   
4. Closure Improvement: Did it re-solve known problems better?
   - Known problems re-solved: 3
   - Median improvement (simpler/more general): +34%
   
5. Compound Rate: Did it spawn productive child hypotheses?
   - Child hypotheses spawned: 8
   - Child hypotheses proven: 3
   - Total research enabled: 47 dependent claims

VERDICT: 
  ✓ Highly generative (90th percentile)
  → Recommend continued investment
  → Surface child hypotheses for investigation
  → Flag unresolved limitations for next researcher
```

**Database state:**
```typescript
findings {
  statement: "GR hypothesis solved 3 known closure problems + 
              2 frontier problems.",
  testsHypothesisId: "claim-gr-postulate",
  outcome: "supports",
}

claimAuditLog {
  claimId: "claim-gr-postulate",
  previousState: "asserted",
  newState: "proven",
  changedAt: <timestamp>,
  reason: "Mercury precession, light deflection, 
           gravitational redshift all confirmed. 
           See findings #521, #522, #523.",
}

limitations {
  statement: "GR does not address quantum gravity. 
             Singularity structure remains unsolved.",
  scope: "interpretive",
}
```

---

## 3. Data Model: SQL ↔ RDF Mapping

### 3.1 SQL (Storage / Operational)

**Drizzle schema** (your current schema + dedup fields):

```typescript
problems          // research domains
agents            // human + AI asserters
claims            // unverified assertions (+ canonical_form, canonical_hash_value)
facts             // verified truths (+ canonical_form, canonical_hash_value)
findings          // empirical test results
evidence          // works supporting claims
citations         // CiTO-typed claim→work links
quotations        // passages from works
works             // bibliographic records
verifications     // verification results
claimResolutions  // how claims were settled
disputes          // competing claims
claimCorrections  // errata + retractions
claimAuditLog     // state transitions

// DEDUP-SPECIFIC TABLES (new):
entityEquivalences      // OWL: entity1 ≡ entity2
propertyEquivalences    // OWL: property1 ≡ property2
deduplicationResults    // audit trail: why this claim is/isn't a duplicate
```

**Constraints:**
- PK on (problemId, canonicalHashValue) ensures uniqueness per problem
- SHACL violations stored in deduplicationResults
- All duplicates logged (audit trail)

### 3.2 RDF (Semantics / Querying)

**Triple store** (reasoning layer):

```ttl
@prefix ap:   <https://example.org/academic-paper/> .
@prefix owl:  <http://www.w3.org/2002/07/owl#> .
@prefix sh:   <http://www.w3.org/ns/shacl#> .

# Every claim → RDF triple + provenance
d:claim-5142
  a ap:Claim ;
  ap:statement "Mercury's perihelion advances 43 arc-seconds per century." ;
  ap:kind ap:empirical ;
  ap:canonicalForm "Mercury | perihelionPrecession | 43.0_arcsecond_per_century" ;
  ap:about d:Mercury ;
  ap:measuredProperty d:perihelionPrecession ;
  ap:measuredValue 43.0 ;
  ap:normalizedUnit qu:arcsecond ;
  ap:asserredBy d:agent-einstein ;
  ap:assertedAt "1920-12-01"xsd:date .

# Ontology: entity equivalences
d:Mercury owl:sameAs d:InnerPlanet ;
          owl:sameAs d:VenusNeighbor .

d:perihelionPrecession owl:equivalentProperty d:orbitShift ;
                        owl:equivalentProperty d:perihelionShift .

# SHACL constraints
ap:ClaimShape a sh:NodeShape ;
  sh:targetClass ap:Claim ;
  sh:sparql [ … uniqueness check … ] ;
  sh:sparql [ … OWL equivalence check … ] .

# Derivation: claim depends on postulate
d:claim-simultaneity-relative
  ap:derivesFrom d:claim-postulate-relativity,
                 d:claim-postulate-light .
```

**SPARQL queries:**

```sparql
# Q1: Find all claims about Mercury
SELECT ?claim ?statement
WHERE {
  ?claim ap:about d:Mercury ;
         ap:statement ?statement .
}

# Q2: Find duplicate candidates (OWL-inferred entity equivalence)
SELECT ?claim1 ?claim2 ?confidence
WHERE {
  ?claim1 ap:about ?entity1 .
  ?claim2 ap:about ?entity2 .
  ?entity1 owl:sameAs* ?entity2 .
  FILTER (?claim1 < ?claim2)
}

# Q3: Find all interpretive claims deriving from postulates
SELECT ?interpretation ?statement ?postulates
WHERE {
  ?interpretation ap:derivesFrom ?post ;
                  ap:statement ?statement .
  ?post ap:kind "postulate" .
}

# Q4: Find frontier problems this hypothesis predicts
SELECT ?frontier ?statement
WHERE {
  ?frontier ap:derivesFrom ?hypothesis ;
            ap:kind "empirical" ;
            ap:statement ?statement .
  FILTER (?hypothesis = <d:claim-relativity-postulate>)
}
```

### 3.3 Bidirectional Sync

```
Write Path (SQL → RDF):
  User files claim in Drizzle
  ↓
  Trigger: INSERT on claims
  ↓
  Compute canonical form + hash
  ↓
  Check deduplication (SQL joins + SHACL)
  ↓
  IF accepted: serialize to RDF triple store
  ↓
  RDF reasoner updates entity/property equivalences
  ↓
  Publish: claim now queryable via SPARQL

Read Path (RDF ← SQL):
  User asks SPARQL query (e.g., "Find all claims about Mercury")
  ↓
  Triple store executes over RDF mirror
  ↓
  Results include OWL-inferred matches
  ↓
  Return to user (with confidence scores + reasoning)
```

---

## 4. User Journeys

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

## 5. Technical Architecture

### 5.1 Stack

```
┌─────────────────────────────────────────────────────┐
│ USER INTERFACE (React/Next.js)                      │
│ • File claims/facts                                 │
│ • Link evidence + citations                         │
│ • Browse five-phase lifecycle                       │
│ • Query via SPARQL (advanced users)                 │
└────────────┬────────────────────────────────────────┘
             │
┌────────────▼────────────────────────────────────────┐
│ APPLICATION LAYER (TypeScript/Node)                 │
│ • Claim filing endpoints (with dedup pipeline)      │
│ • Evidence linking                                  │
│ • Citation management                               │
│ • Verification workflow                             │
│ • RDF ↔ SQL sync                                    │
└────────────┬────────────────────────────────────────┘
             │
    ┌────────┴──────────┐
    │                   │
┌───▼────────────────┐  │   ┌──────────────────────┐
│ DATABASE (PG+SQL)  │  │   │ RDF TRIPLE STORE     │
│                    │  │   │ (Virtuoso/RDF4J)     │
│ • claims           │  │   │                      │
│ • facts            │  │   │ • SPARQL queries     │
│ • evidence         │  │   │ • OWL reasoning      │
│ • citations        │  │   │ • SHACL validation   │
│ • dedup results    │  │   │ • Graph traversal    │
│                    │  │   │                      │
└────────────────────┘  │   └──────────────────────┘
                        │
    ┌───────────────────┴──────────────────┐
    │                                      │
┌───▼─────────────────────┐     ┌─────────▼─────────┐
│ VALIDATION LAYER        │     │ REASONING ENGINE  │
│                         │     │                   │
│ • SHACL validator       │     │ • OWL reasoner    │
│   (py-shacl)            │     │   (Hermit/Pellet) │
│ • Canonical form        │     │ • Entity equiv.   │
│   extraction (NLP)      │     │ • Property equiv. │
│ • Hash computation      │     │ • Inference rules │
│                         │     │                   │
└─────────────────────────┘     └───────────────────┘
```

### 5.2 Data Flow: File a Claim

```
1. User submits claim
   └─→ POST /claims { statement, kind, domain, confidence, source }

2. Normalize (async)
   └─→ Lowercase, trim, remove extra spaces
   └─→ Store in memory

3. Extract canonical form (via LLM or NLP)
   └─→ Call Claude API: "Extract canonical triple"
   └─→ Output: "Mercury | perihelionPrecession | 43.0_arcsecond_per_century"

4. Compute hash
   └─→ SHA256(canonical_form)
   └─→ Output: "a1b2c3d4e5f6..."

5. Query SQL: exact match check
   └─→ SELECT * FROM claims 
       WHERE problemId = ? AND canonicalHashValue = ?
   └─→ Result: found/not found

6. Query OWL: entity/property equivalences
   └─→ Call reasoner with extracted entities/properties
   └─→ Result: [{ entity1, entity2, confidence }, ...]

7. Run SHACL validation
   └─→ Load shapes from /shapes/claims.ttl
   └─→ Create RDF representation of new claim
   └─→ Validate against shape constraints
   └─→ Result: conforms true/false + violations[]

8. Decision tree:
   IF exact_match → reject as duplicate
   ELSE IF owl_match & confidence > 0.85 → flag as potential duplicate
   ELSE IF shacl_violation → reject with error
   ELSE → accept and store

9. Store in Drizzle
   └─→ INSERT claims { id, statement, kind, canonical_form, 
                       canonical_hash_value, dedup_confidence, ... }
   └─→ INSERT deduplicationResults { matching metadata }

10. Sync to RDF triple store
    └─→ Serialize claim to RDF
    └─→ POST to /rdf/claims
    └─→ Triple store indexes it
    └─→ Reasoner updates inferences

11. Return to user
    └─→ { status: "accepted", claimId, deduplicateConfidence: 1.0 }
```

---

## 6. Five-Phase Cycle in the Product

### 6.1 Input Phase (Accumulate Knowledge)

**Where it happens:**
- User files claims in problem space
- System ingests works (papers, books, datasets)
- Evidence links claims to works

**Product features:**
- Problem scoping UI
- Claim filing form (with dedup)
- Bibliography management (works table)
- Source tracking (sources table, with reliability scores)

**Data:**
```
claims.count ← how many assertions in this problem?
evidence.count ← how much evidence do we have?
works.count ← how much prior art have we ingested?
```

### 6.2 Synthesis Phase (Remix Concepts)

**Where it happens:**
- Interpretive claims (derived from postulates)
- Citations (claim ↔ work relationships, CiTO-typed)
- Concept linking (via RDF references)

**Product features:**
- "Derive new interpretation" button
  - User provides: postulates + reasoning
  - System checks: does this derivation trace back logically?
- Citation graph visualization
  - Shows what extends what, what contradicts what
- Concept browser
  - Interactive exploration of related claims

**Query:**
```sparql
# Show all interpretations deriving from postulate X
SELECT ?interpretation ?statement
WHERE {
  ?interpretation ap:derivesFrom ?postulate ;
                  ap:kind "interpretive" ;
                  ap:statement ?statement .
  FILTER (?postulate = <d:claim-postulate-1>)
}
```

### 6.3 Frontier Phase (Attack Open Problems)

**Where it happens:**
- Empirical claims with predictions
- Findings that test hypotheses
- Disputes between competing claims

**Product features:**
- "Identify frontier problem" modal
  - User articulates: what unsolved problem does this theory address?
  - System links: what claims support this frontier problem?
- Finding tracker
  - User logs test results (outcome: supports/refutes/inconclusive)
  - System traces back to hypothesis
- Dispute resolution UI
  - Two competing claims → collect evidence → vote on winner

**Data:**
```
findings { testsHypothesisId, outcome, supportedByEvidence }
disputes { claimId1, claimId2, preferredClaimId }
```

### 6.4 Closure Phase (Re-solve Known Problems)

**Where it happens:**
- Citations with "extends" or "improves" kind
- Claim resolutions (how this claim was settled)
- Prior art contextualization

**Product features:**
- "How does this improve on prior work?" form
  - User provides: prior approach + their approach + improvements
  - System links: citations (extends/improves)
- Comparison view
  - Show parallel approaches to same problem
  - Highlight trade-offs and advantages
- Generalization tracker
  - Does this claim unify multiple prior theories?

**Query:**
```sparql
# Show what prior theories this extends
SELECT ?citedWork ?kind ?rationale
WHERE {
  ?citation ap:citingClaimId ?claim ;
            ap:citedWorkId ?citedWork ;
            ap:kind ?kind ;
            ap:rationale ?rationale .
  FILTER (?kind IN ("extends", "improves", "unifies"))
}
```

### 6.5 Evaluation Phase (Assess Generativeness)

**Where it happens:**
- Automated scoring of hypothesis impact
- Limitation flagging (honest assessment of what's unresolved)
- Child hypothesis identification (what research does this enable?)

**Product features:**
- "Hypothesis Dashboard"
  - Generativeness score (0–100)
  - Phase breakdown: input coverage, synthesis power, frontier expansion, closure improvement, compound rate
  - Top limitations (flagged by community)
  - Child hypotheses (ranked by validation rate)
  
- "What's Unresolved?" panel
  - Limitations (honest gaps)
  - Open disputes
  - Frontier problems still unsolved
  
- "Next Researcher" brief
  - Automated summary: what this hypothesis proved + disproved + left open
  - Recommendations for follow-up work

**Computed metrics:**
```typescript
generativenessScore = {
  inputCoverage: (claimsWithHypothesis / totalClaims) * 0.2,
  synthesisPower: (interpretiveClaimsFromPostulates / totalInterpretations) * 0.2,
  frontierExpansion: (frontierProblemsEnabled / totalFrontierProblems) * 0.2,
  closureImprovement: (knownProblemsReSolved / totalKnownProblems) * 0.2,
  compoundRate: (childHypothesesSpawned / totalHypotheses) * 0.2,
}
```

---

## 7. Compliance & Governance

### 7.1 Deduplication Audit Trail

Every decision to accept/reject/merge a claim is logged:

```
deduplicationResults {
  sourceId: "claim-5142",
  targetId: "claim-4521" (if duplicate found),
  matchType: "entity_equivalence",
  confidence: 0.94,
  checkedAt: <timestamp>,
  checkedByMethod: "owl_reasoned",
  shaclViolation: true,
  violationMessage: "...",
  humanReviewRequired: false,
  metadata: { owlInferences: [...], evidence: [...] }
}
```

**Query:** "What duplicates did we find and why?"
```sparql
SELECT ?claimId ?targetId ?matchType ?confidence
WHERE {
  ?dedup ap:sourceId ?claimId ;
         ap:targetId ?targetId ;
         ap:matchType ?matchType ;
         ap:confidence ?confidence .
  FILTER (?confidence > 0.8)
}
```

### 7.2 Claim Lifecycle Transparency

Every state transition logged:

```
claimAuditLog {
  claimId: "claim-5142",
  previousState: "asserted",
  newState: "proven",
  changedAt: <timestamp>,
  changedByAgentId: "agent-einstein",
  reason: "Mercury precession measured. Light deflection confirmed. 
           Gravitational redshift observed. Hypothesis validated.",
  metadata: { evidenceCount: 47, findingsLinked: [...] }
}
```

### 7.3 PII Handling

All agent data (email, organization, credentials) marked as PII:
- Stored separately (encryption at rest)
- Accessible only to agent owner + system admins
- Never in public RDF exports

---

## 8. Roadmap

### Phase 0 (MVP: Now)
- [ ] Claim filing with basic dedup (hash-only)
- [ ] Evidence + citation linking
- [ ] Five-phase dashboard (display only)
- [ ] PostgreSQL backend

### Phase 1 (Semantic Validation: Q3 2024)
- [ ] SHACL validation integrated
- [ ] OWL ontology bootstrap (per problem domain)
- [ ] Entity/property equivalence tables
- [ ] RDF triple store (read-only mirror)
- [ ] Deduplication audit trail

### Phase 2 (Reasoning Engine: Q4 2024)
- [ ] OWL reasoner integration (Hermit/Pellet)
- [ ] Automated canonical form extraction (NLP)
- [ ] SPARQL query UI (advanced users)
- [ ] Inferences propagated to SQL

### Phase 3 (Hypothesis Lifecycle: Q1 2025)
- [ ] Five-phase dashboard (interactive)
- [ ] Generativeness scoring engine
- [ ] Child hypothesis identification
- [ ] "Next Researcher" brief generation

### Phase 4 (Scale & Polish: Q2 2025)
- [ ] Multi-problem workspace
- [ ] Collaborative dispute resolution
- [ ] API for external reasoning engines
- [ ] Bulk import from arXiv/PubMed

---

## 9. Success Metrics

### 9.1 Deduplication Accuracy

- **Precision:** Of flagged duplicates, % actually duplicates (goal: >95%)
- **Recall:** Of actual duplicates, % that we catch (goal: >90%)
- **False positive rate:** % that users override as "actually distinct" (goal: <5%)

### 9.2 Adoption

- Active problems: #
- Claims filed: #
- Verified facts: #
- Community contributors: #

### 9.3 Research Quality

- Five-phase completeness: % of claims with input + synthesis + frontier + closure + evaluation (goal: >70%)
- Evidence density: avg evidence per claim (goal: >5)
- Limitation honesty: % of hypotheses with ≥1 documented limitation (goal: >80%)

### 9.4 Platform Reliability

- Uptime: 99.9%
- Dedup latency: <800ms per claim
- SPARQL query latency: <200ms (p95)

---

## 10. Product Philosophy

**PALS is not:**
- ❌ A publishing platform (no peer review process)
- ❌ A knowledge base (no static snapshots)
- ❌ An LLM wrapper (uses LLM only for canonical form extraction)
- ❌ A citation manager (though it manages citations)

**PALS is:**
- ✅ A **structured research workspace** where every assertion is explicit
- ✅ A **deduplication engine** powered by RDF/OWL semantics
- ✅ A **hypothesis tracker** that forces five-phase rigor
- ✅ An **evidence chain** linking claims → works → findings
- ✅ A **governance tool** (audit trails, lifecycle, disputes)

**Core principle:** *Make the invisible visible.*
- Hidden assumptions (postulates) → explicit
- Duplicate thinking (same claim, different words) → detected
- Vague lifecycle (is this proven?) → explicit state
- Scattered evidence (does this work support that claim?) → linked
- Unresolved tensions (what did this NOT solve?) → documented

---

## Appendix A: Sample RDF Export

When a researcher exports their problem space as RDF:

```turtle
@prefix ap: <https://example.org/academic-paper/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .

# Problem
d:problem-relativity
  a ap:Problem ;
  ap:title "General Relativity and Its Implications" ;
  ap:domain "theoretical physics" .

# Postulates (foundational)
d:postulate-1
  a ap:Claim ;
  ap:kind "postulate" ;
  ap:statement "The equivalence principle: inertial mass = gravitational mass." .

d:postulate-2
  a ap:Claim ;
  ap:kind "postulate" ;
  ap:statement "General covariance: laws of nature same in all reference frames." .

# Interpretations (derived)
d:claim-spacetime-curvature
  a ap:Claim ;
  ap:kind "interpretive" ;
  ap:statement "Space-time is curved by mass-energy." ;
  ap:derivesFrom d:postulate-1, d:postulate-2 .

# Frontier (unsolved)
d:frontier-mercury
  a ap:Claim ;
  ap:kind "empirical" ;
  ap:statement "Mercury's perihelion advances 43 arc-seconds per century." ;
  ap:predictedObservable "Observed perihelion shift matches GR prediction." .

# Finding (test result)
d:finding-1919-eclipse
  a ap:Finding ;
  ap:statement "1919 eclipse: light deflection measured at 1.7 arc-seconds." ;
  ap:testsHypothesisId d:postulate-2 ;
  ap:outcome "supports" .

# Closure (improvement)
d:citation-newton
  a ap:Citation ;
  ap:citingClaimId d:postulate-2 ;
  ap:citedWorkId d:work-newton-principia ;
  ap:kind "extends" ;
  ap:rationale "GR contains Newton's gravity as weak-field limit." .

# Ontology
d:Mercury owl:sameAs d:InnerPlanet .
d:perihelionPrecession owl:equivalentProperty d:perihelionShift .

# Evaluation
d:problem-relativity
  ap:generativenessScore 0.91 ;
  ap:frontierProblemsEnabled 5 ;
  ap:knownProblemsReSolved 3 ;
  ap:childHypothesesSpawned 8 .
```

---

## Appendix B: API Reference (Core Endpoints)

```typescript
// File a claim (with dedup)
POST /problems/:problemId/claims
  Body: { statement, kind, domainContext, confidence, source }
  Response: { status, claimId?, potentialDuplicates?, violations? }

// Link evidence
POST /claims/:claimId/evidence
  Body: { workId, quotationId?, supports, kind, note }
  Response: { evidenceId, linkedAt }

// File a finding
POST /problems/:problemId/findings
  Body: { statement, testsHypothesisId, outcome }
  Response: { findingId }

// Trace hypothesis lifecycle
GET /claims/:claimId/lifecycle
  Response: { phases: [input, synthesis, frontier, closure, evaluation] }

// Query via SPARQL (advanced)
POST /sparql
  Body: { query: "SELECT ... WHERE { ... }" }
  Response: { results: [...], inferenceMethod, executionTime }

// Export problem as RDF
GET /problems/:problemId/export
  Response: (RDF/Turtle file)
```

---

**This is PALS: where hypotheses don't just survive—they live transparent, testable lives.**
