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
>
> **Data model.** The schema described here is **`frame_core`** — the *current*
> implementation. Its formal convergence target is the FRAME data model
> (`static/refs/schemas/frame-schema.ts` + `frame-vocabulary.md`); the roadmap that grows
> `frame_core` onto it is [frame-adoption-plan.md](../history/frame-adoption-plan.md)
> (milestones DM-1…DM-7). The **Phase 0–4** numbering in §7 below is the
> *capability* axis (dedup → reasoning), which is orthogonal to those DM
> milestones — do not conflate the two "Phase 2"s.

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
  qualityStatus: "ASR",     // 2-D claim state (DM-1)
  lifecyclePhase: "ACT",    // the 5-name `lifecycleStatus` ("asserted") is a derived view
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

> **Authoritative model.** `frame_core` has adopted the FRAME data model
> (DM-1…DM-7; see [frame-adoption-plan.md](../history/frame-adoption-plan.md) and
> `static/refs/schemas/frame-schema.ts`). In particular **a claim's state is now the 2-D
> pair `(quality_status, lifecycle_phase)`** — the single `lifecycleStatus` and
> the `confidence` band shown in the §2 examples are *derived views*
> (`frameLifecycleLabel()`), not stored truth. The live source of truth is
> `src/generated/db/schema.ts`.

**Drizzle schema** (grouped; see schema.ts for the full column set):

```typescript
// Core assertions
problems          // research domains + problem tuple (Σ,φ,A,Ru,C,I,M) + problem_verdict, verdict_confidence
agents            // human + AI asserters
claims            // assertions: 2-D state (quality_status × lifecycle_phase) + canonical_form/hash
facts             // facts: kind (given|definitional|constraint|derived), truth_value, provisional
findings          // empirical test results
evidence          // works supporting claims (+ E:* evidenceType strength)
citations         // CiTO-typed claim→work links
quotations        // passages from works
works             // bibliographic records (+ peer_review status)
verifications · claimResolutions · disputes · claimCorrections · claimAuditLog

// FRAME epistemic core (DM-1..DM-4)
claimRelationships     // claim DAG: implies/depends_on/... (acyclicity enforced)
clauses · clauseStatusUpdates   // verdict-critical clauses; confidence = N_sat/N_crit
constructions · obstructions · reductions · formalModels   // structural knowledge + computed frontier

// FRAME method-side (DM-5) + monitor (DM-6)
strategies · steps · executions · trials · proposedTrials · gateRecords · structuralScans · sessions
watchConditions · observations   // the living monitor

// Dedup + reasoning substrate
entityEquivalences · propertyEquivalences · deduplicationResults
ontologyAxioms · canonicalTripleCandidates · reasoningInferences
```

> The exact table/column inventory should be **generated** from the Drizzle schema
> rather than hand-maintained — this list drifted once already (see the doc-hygiene
> report). Treat it as a guide; `schema.ts` is canonical.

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

### Phase 0 (MVP) — **SHIPPED**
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
- [x] Claim lifecycle-transition audit (§6.2) — `PATCH /claims` appends a
      `claim_audit_log` row on every `lifecycleStatus` change, atomically with
      the update and requiring an explicit `changedByAgentId`
      (`src/application/crud/factory.ts`, `applyUpdate`).

### Phase 1a (Semantic deduplication — curated, SQL-native) — **SHIPPED**

The high-value slice of Phase 1, delivered without an RDF triple store or OWL
reasoner: the equivalence relation is **curated** (agent-asserted rows) and
traversed transitively in SQL, so a match is deterministic and never
model-inferred, and only ever raises a human-review flag — never gating a write
(PALS's LAW).

- [x] Entity/property equivalence tables (`entity_equivalences`,
      `property_equivalences`) — created (migration `0001`); agent-attributed,
      problem-scoped, with full CRUD (`EntityEquivalence` / `PropertyEquivalence`).
- [x] Canonical triple (`subject`·`predicate`·`object`) on claims & facts —
      explicit/curated only; **no LLM extraction** in this tier.
- [x] Semantic near-duplicate gate — `src/domain/semantic-dedup.ts` (pure,
      transitive widest-path closure) wired into create: a curated-equivalence
      match is **accepted** and logged as `entity_equivalence` with
      `human_review_required = true` — never a hard reject (§2.1).
- [x] Review / resolve surface — `GET /dedup-reviews` (pending queue) +
      `POST /dedup-reviews/:id/resolve` (`merged` supersedes the source via the
      §6.2 audit path, claims-only | `kept_distinct`) —
      `src/application/dedup-review.ts` (migration `0002`).

### Phase 1 (Semantic validation) — **SHIPPED** (Docker: Apache Jena Fuseki)

Per operator directive the external dependency is containerized: one Fuseki
service (docker-compose `fuseki`, `stain/jena-fuseki`) provides the RDF mirror,
SPARQL 1.1 and SHACL. Every triple-store route is config-gated (`FUSEKI_URL`) and
degrades to `501` when the store is absent, so the SQL backend never hard-depends
on it (PALS's LAW: writes stay independent). Verified live against a real Fuseki
container (`FUSEKI_URL`-gated integration tests in `test/integration/`).

- [x] RDF triple store (read-only mirror) — a Fuseki named graph per problem.
      `POST /problems/:id/sync` loads it from the deterministic Turtle projection
      (`src/application/rdf/export.ts`); `GET /problems/:id/export` serves the
      same Turtle straight from SQL. Client: `src/infrastructure/triplestore.ts`.
- [x] SPARQL query surface — `POST /sparql` (Appendix B) proxied to Fuseki;
      transitive equivalence closure (`owl:sameAs*`) answered by SPARQL property
      paths, so **no OWL reasoner container is required**.
- [x] SHACL validation integrated — `GET /problems/:id/validate` evaluates the
      §3.2 ClaimShape as SHACL-SPARQL constraints against the problem graph
      (`src/application/rdf/shacl.ts`); runs off the write path by design.
- [x] OWL ontology (per problem domain) — curated equivalences are emitted as
      `owl:sameAs` / `owl:equivalentProperty` in the export and queried via
      property paths. A full OWL *reasoner* (subclass/range inference) remains
      Phase 2.

### Phase 2 (Reasoning Engine) — **SHIPPED**
- [x] OWL reasoner integration — `src/infrastructure/owl-reasoner.ts` provides
      a config-gated external reasoner hook (`OWL_REASONER_URL`) for HermiT/Pellet
      wrappers, with a deterministic local OWL fragment for transitive
      entity/property subsumption, mutual-subsumption equivalence, and
      domain/range propagation. Outputs are stored as `reasoning_inferences`.
- [x] Automated canonical-triple extraction — `POST
      /problems/:id/reasoning/extract` writes advisory
      `canonical_triple_candidates`; deployments can set
      `CANONICAL_EXTRACTOR_URL` for an NLP/LLM extractor, otherwise the backend
      uses `deterministic_pattern_v1`. Extraction never gates a write.
- [x] Inferences propagated to SQL — `POST
      /canonical-triple-candidates/:id/resolve` materializes accepted claim/fact
      triples; `POST /reasoning-inferences/:id/resolve` materializes accepted
      equivalences into `entity_equivalences` / `property_equivalences` and
      accepted subsumption/domain/range inferences into `ontology_axioms`.

### Phase 3 (Hypothesis Lifecycle / Evaluate) — **SHIPPED**

Deterministic and SQL-native (no LLM, no inference): a score is a function of
stored rows. Unblocked by the `claim_relationships` derivation graph (DM
milestones). Sub-scores with no denominator for a hypothesis are reported
`null` + a note, never faked (PALS's LAW / Rule 2).

- [x] Generativeness scoring engine — `src/domain/generativeness.ts` (pure: five
      weighted sub-scores over claims + `claim_relationships` + findings +
      citations); `GET /problems/:id/generativeness`.
- [x] Child hypothesis identification — surfaced per hypothesis in the brief
      (`childHypotheses`) and counted by the `compoundRate` sub-score.
- [x] "Next Researcher" brief generation — `src/domain/next-researcher-brief.ts`
      (pure projection: proved / disproved / open + child hypotheses +
      limitations + generativeness); `GET /problems/:id/brief`. Backed by the new
      `limitations` table (migration 0009).

### Phase 4 (Scale) — **SHIPPED**
- [x] API for external reasoning engines — `OWL_REASONER_URL` delegates inference
      to an external HermiT/Pellet-style service (`src/infrastructure/owl-reasoner.ts`,
      `runOwlReasoner`), with the built-in `localOwlReason` fallback; external
      output stays advisory/human-gated (Phase 2). The same pattern exists for
      extraction (`CANONICAL_EXTRACTOR_URL`).
- [x] Bulk import from arXiv/PubMed — `POST /problems/:id/bibliography/import`:
      pure parsers (`src/domain/bibliographic-import.ts`) over a fetched or supplied
      feed, idempotently upserting `works` by a new `external_id` (migration 0010).
      Config-gated fetchers (`ARXIV_API_URL` / `PUBMED_API_URL`), injectable for
      tests. Untrusted feed content is validated before persistence (PALS's LAW).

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

## 9. Read Path & Write Path (paper bridge)

The frame is symmetric with how researchers work with papers: they **read** papers
into structured knowledge and **write** structured knowledge back into papers. The
backend makes both first-class as deterministic projections between the frame_core
storage shape and the academic-paper document model
([static/refs/schemas/academic-paper.ts](../../static/refs/schemas/academic-paper.ts)) — which share
their claim / work / citation / evidence vocabularies by design (the enum sets are
identical except for two extra evidence kinds in frame_core). No LLM; pure data
reshaping, verified against the schema.

### 9.1 Write path — "Writing Papers" — **BUILT**

`composeAcademicPaper(bundle)`
([src/application/papers/compose.ts](../../src/application/papers/compose.ts))
projects a problem's claims / works / evidence / citations / quotations / findings
into an academic-paper document, and is verified against `RefinedAcademicPaperSchema`
(the projection checks its own output — PALS's Law). Lossy boundaries are returned
in `dropped`, never hidden: claims/findings attach to a synthetic `section-body`;
`epistemicMethod` and authorship are synthesized placeholders (frame_core has none);
a finding may only test a `hypothesis`-kind claim; references to ids absent from the
bundle are pruned. Covered by
[test/application/papers/compose.test.ts](../../test/application/papers/compose.test.ts).

### 9.2 Read path — "Loading Papers" — **PARTIAL**

`ingestAcademicPaper(doc)`
([src/application/papers/ingest.ts](../../src/application/papers/ingest.ts)) projects an
**already-structured** academic-paper document into persistable frame_core rows,
reporting every synthesized field and skipped row in `skipped` (a synthetic
agent/domain/confidence is supplied where frame_core requires one; work-less evidence
and claim-less citations are skipped because frame_core mandates those foreign keys).
Verified by ingesting the real
[relativity fixture](../../static/fixture/relativity-instance.json) in
[test/application/papers/fixture.roundtrip.test.ts](../../test/application/papers/fixture.roundtrip.test.ts),
which also asserts the round trip `ingest → compose → re-validate`.

> **Phase 2 boundary:** turning raw prose into reviewed canonical-triple candidates
> is now built through `POST /problems/:id/reasoning/extract`, with an optional
> `CANONICAL_EXTRACTOR_URL` NLP/LLM hook and deterministic fallback. Turning a raw
> PDF file directly into a full structured academic-paper document remains out of
> scope for this backend slice; PDF parsing should feed extracted text into the
> advisory candidate path, then require review before materialization.

## 10. Non-Goals (explicitly out of scope)

The frame is also usable as a personal *methodology* — but the following are ways a
**human** uses the idea, not software the backend provides, and are out of scope:

- **Curriculum / teaching design** (assigning papers as "Input", grading "Synthesis", …).
- **The reading/writing "thinking-tool" workflow** as a guided product feature.
- **Worked tutorial examples** (e.g. the graph-search illustration) used to teach the frame.

These belong in a methodology write-up, not the backend specification. The backend
provides the *substrate* (the read/write projections of §9, the entities, the dedup
and lifecycle engines); how a researcher drives it is theirs.

---

**Related:** [Frontend definition](./product-definition-frame-frontend.md) ·
[Product overview & philosophy](./product-definition-frame.md)
