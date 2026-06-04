---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-04"
---

# Product Definition — FRAME Backend

**Working Title:** FRAME (Formulate · Research · Attack · Merge · Evaluate) — **Backend**
**Thesis:** The server-side substrate where every claim and fact is structured, deduplicated by semantic equivalence, persisted with full provenance, and traced through a five-phase hypothesis validation cycle.

> **Scope.** This document defines the **backend** only — the data model, the
> deduplication / semantic-validation engine, the RDF/SPARQL layer, the
> lifecycle and generativeness computation, governance, and the HTTP API. It is
> the specification this repository is measured against. The user-facing
> experience (UI, dashboards, visualizations, journeys) lives in
> [product-definition-frame-frontend.md](./product-definition-frame-frontend.md).
> Product-level vision and philosophy live in
> [product-definition-frame.md](./product-definition-frame.md).

---

## 1. What the backend solves

Researchers and AI systems generate claims and findings constantly, but at the
data layer:

- **Duplicates proliferate** — the same insight, articulated differently, is never detected without canonicalization + semantic matching.
- **Provenance is opaque** — who asserted what, when, with what confidence, from which source?
- **Validation is informal** — claims live in a state of limbo (asserted? proven? refuted?) unless lifecycle is an explicit, constrained column.
- **Relationships are invisible** — how a finding relates to prior work must be a queryable edge, not prose.
- **Evidence is fragmented** — citations and quotations must be linked rows, not scattered references.

The backend answers these with: first-class assertion tables, an explainable
deduplication engine (SHACL + OWL + semantic hashing), an explicit constrained
lifecycle, a traceable evidence chain, and a hypothesis cycle backed by stored
metrics.

---

## 2. Backend capabilities (per phase)

### 2.1 Structured Assertion (Phase 1: Input)

**Input received:** a claim or fact with metadata.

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

### 2.2 Evidence & Citation Persistence (Phase 2: Synthesis)

**Input received:** works (papers, books, data) that support/refute/contextualize the claim.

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

The persisted citation + evidence edges are what make a claim's **citation
graph** queryable: who asserted it (agent), what backs it (works, quotations),
what contradicts it (disputes), what it supports/extends (dependent claims).
Rendering that graph is a frontend concern.

### 2.3 Findings & Frontier Data (Phase 3: Frontier)

**Input received:** an unsolved problem a hypothesis addresses, plus test results.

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

### 2.4 Closure Citations (Phase 4: Closure)

**Input received:** how an approach improves on prior solutions.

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

> **Implementation note.** The `citationKind` vocabulary must include
> `improves` and `unifies` for this query to be representable. The current
> schema has `extends` only.

### 2.5 Generativeness Computation (Phase 5: Evaluation)

**System computes:** a generativeness score from stored data.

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

**Drizzle schema** (current schema + dedup fields):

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

## 4. Backend Architecture

### 4.1 Stack (server-side layers)

The UI layer is defined in the frontend document; everything below the
application layer is in scope here.

```
┌────────────────────────────────────────────────────┐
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

### 4.2 Data Flow: File a Claim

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

> **PALS's Law contract.** Step 3 calls an LLM/NLP component to extract the
> canonical form. Its output is untrusted: the canonical triple, the hash, and
> the dedup verdict must each be validated (SHACL conformance, hash determinism,
> confidence thresholds) before a row is committed. Absence of that verification
> is an architectural defect, not a runtime bug.

---

## 5. Five-Phase Cycle — Backend Mechanics

Where each phase happens in storage, and the queries that read it. The UI
features for each phase are in the frontend document.

### 5.1 Input Phase (Accumulate Knowledge)

**Where it happens:**
- Claims filed in problem space.
- Works ingested (papers, books, datasets).
- Evidence links claims to works.

**Data:**
```
claims.count ← how many assertions in this problem?
evidence.count ← how much evidence do we have?
works.count ← how much prior art have we ingested?
```

### 5.2 Synthesis Phase (Remix Concepts)

**Where it happens:**
- Interpretive claims (derived from postulates).
- Citations (claim ↔ work relationships, CiTO-typed).
- Concept linking (via RDF references).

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

### 5.3 Frontier Phase (Attack Open Problems)

**Where it happens:**
- Empirical claims with predictions.
- Findings that test hypotheses.
- Disputes between competing claims.

**Data:**
```
findings { testsHypothesisId, outcome, supportedByEvidence }
disputes { claimId1, claimId2, preferredClaimId }
```

### 5.4 Closure Phase (Re-solve Known Problems)

**Where it happens:**
- Citations with "extends" or "improves" kind.
- Claim resolutions (how this claim was settled).
- Prior art contextualization.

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

### 5.5 Evaluation Phase (Assess Generativeness)

**Where it happens:**
- Automated scoring of hypothesis impact.
- Limitation flagging (honest assessment of what's unresolved).
- Child hypothesis identification (what research does this enable?).

Scoring formula and stored state: see §2.5.

---

## 6. Compliance & Governance

### 6.1 Deduplication Audit Trail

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

### 6.2 Claim Lifecycle Transparency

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

### 6.3 PII Handling

All agent data (email, organization, credentials) marked as PII:
- Stored separately (encryption at rest)
- Accessible only to agent owner + system admins
- Never in public RDF exports

---

## 7. Backend Roadmap

Backend slices of the product roadmap. Frontend milestones are tracked in the
frontend document.

### Phase 0 (MVP)
- [x] Claim filing with basic dedup (hash-only) — `src/domain/dedup.ts`
      (canonicalize + SHA-256) gated in `src/application/crud/factory.ts`;
      exact canonical-hash match within a problem → `409 duplicate_resource`.
      Applies to both `POST /claims` and `POST /facts`.
- [x] Evidence + citation linking — `evidence` and `citations` CRUD resources
      with real Drizzle persistence (`src/application/crud`).
- [x] PostgreSQL backend — `src/generated/db/schema.ts` is the source of truth;
      migration baseline regenerated under `drizzle/`.
- [x] Deduplication audit trail — `deduplication_results` table (§6.1); every
      accept (`no_match`) and reject (`exact_hash`) is logged. *Brought forward
      from Phase 1 because the hash-only gate already needs it.*

### Phase 1 (Semantic Validation)
- [ ] SHACL validation integrated
- [ ] OWL ontology bootstrap (per problem domain)
- [ ] Entity/property equivalence tables (`entity_equivalences`,
      `property_equivalences`) — **not yet created** (no stub tables)
- [ ] RDF triple store (read-only mirror)
- [x] Deduplication audit trail — done in Phase 0 (see above)

### Phase 2 (Reasoning Engine)
- [ ] OWL reasoner integration (Hermit/Pellet)
- [ ] Automated canonical form extraction (NLP)
- [ ] Inferences propagated to SQL

### Phase 3 (Hypothesis Lifecycle)
- [ ] Generativeness scoring engine
- [ ] Child hypothesis identification
- [ ] "Next Researcher" brief generation (data + summary)

### Phase 4 (Scale)
- [ ] API for external reasoning engines
- [ ] Bulk import from arXiv/PubMed

---

## 8. Backend Success Metrics

### 8.1 Deduplication Accuracy

- **Precision:** Of flagged duplicates, % actually duplicates (goal: >95%)
- **Recall:** Of actual duplicates, % that we catch (goal: >90%)
- **False positive rate:** % that users override as "actually distinct" (goal: <5%)

### 8.2 Research Quality (data-backed)

- Five-phase completeness: % of claims with input + synthesis + frontier + closure + evaluation (goal: >70%)
- Evidence density: avg evidence per claim (goal: >5)
- Limitation honesty: % of hypotheses with ≥1 documented limitation (goal: >80%)

### 8.3 Platform Reliability

- Uptime: 99.9%
- Dedup latency: <800ms per claim
- SPARQL query latency: <200ms (p95)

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

**Related:** [Frontend definition](./product-definition-frame-frontend.md) ·
[Product overview & philosophy](./product-definition-frame.md)
