---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code (system-architect skill)"
  date: "2026-06-04"
---

# Phase 2 Reasoning Layer Specification

Status: revised implementation spec — current backend enforcement documented
Applies to: Problem Studio backend Phase 2
Last updated: 2026-06-05

> **Revision note (2026-06-04).** This revision folds in an architectural review.
> Three changes are load-bearing and supersede the prior text: (1) external-service
> failure semantics are now **decided**, not deferred (§15); (2) candidate
> extraction is required to be **idempotent / de-duplicated** (§7.1); (3)
> accepted-candidate materialization must use **optimistic concurrency and write
> the prior value to history** (§7.2). The 2026-06-05 backend now enforces these
> P0 controls with route and unit regression tests. A new stakeholders map
> (§1.1), quality-attribute scenarios (§14.1), and a prompt-injection threat
> entry (§14.2) make the safety model defensible rather than implied. The
> completeness gaps (§18) remain prioritized so follow-on production hardening
> does not get confused with the core review-gate invariants.

> **Numbering note.** "Phase 2" here is the **capability roadmap's** Phase 2 — the
> advisory reasoning engine — per
> [product-definition-frame-backend.md](../product/product-definition-frame-backend.md) §7.
> It is a *different axis* from the FRAME **data-model** adoption milestones
> (`DM-1…DM-7`) in [frame-adoption-plan.md](../history/frame-adoption-plan.md). This spec
> owns the reasoning pipeline; the DM milestones own the schema underneath it.

Primary implementation paths:

- `src/application/reasoning/routes.ts`
- `src/domain/canonical-triples.ts`
- `src/infrastructure/canonical-extractor.ts`
- `src/infrastructure/owl-reasoner.ts`
- `src/external-services/canonical-extractor-service.ts`
- `src/external-services/owl-reasoner-service.ts`
- `src/external-services/provider-fixtures.ts`
- `src/generated/db/schema.ts`
- `drizzle/0003_premium_hammerhead.sql`

## 1. Purpose

The Phase 2 reasoning layer turns unstructured or semi-structured research text
and curated ontology assertions into reviewable reasoning artifacts. It exists
to help Problem Studio move from exact/hash and curated semantic matching toward
machine-assisted hypothesis work without allowing model output to mutate
authoritative records without review.

The layer has two coordinated responsibilities:

1. Canonical-triple extraction:
   Convert text into candidate `subject`, `predicate`, `object` triples.
2. OWL-style inference:
   Convert ontology axioms and curated equivalences into candidate reasoning
   inferences.

Both responsibilities are advisory by design. Generated outputs are persisted
as pending records, reviewed explicitly, and only then materialized into SQL
tables that the rest of the system treats as authoritative.

## 1.1 Stakeholders and concerns

The safety story of this layer rests on a single act — review — so the people who
defend it must be named. A concern with no stakeholder will not be defended.

| Stakeholder | Primary concern | Where addressed |
|---|---|---|
| Researcher (writer) | Useful candidates, low noise | §7.1 idempotency/dedup |
| **Reviewer** | The review gate stays trustworthy at volume | §14.1 scenarios; §16 observability; §18 P0 |
| Operator | Bounded latency/cost; graceful external failure | §15 (decided); §17 limits; §18 #7 |
| Security | Untrusted-text blast radius into authoritative writes | §14.2 threat model |
| Safety / eval owner | Extractor quality drift over time | §18 #4 (eval harness, P0) |
| Business owner | Cost per unit of reasoning when external models are on | §17; §18 #7 |

The reviewer and the eval owner are the load-bearing stakeholders the AI-agent
dimension introduces; both were implicit in the prior draft and are made explicit
here.

## 2. Current State

The current backend does not embed a neural NLP model, hosted LLM client,
embedding model, prompt chain, or provider SDK. Instead it implements:

- A deterministic local extractor named `deterministic_pattern_v1`.
- An external NLP/LLM extractor hook controlled by `CANONICAL_EXTRACTOR_URL`.
- A deterministic local OWL-style reasoner named `local_owl_fragment_v1`.
- An external OWL reasoner hook controlled by `OWL_REASONER_URL`.
- SQL persistence for pending extraction candidates and reasoning inferences.
- Review endpoints that accept or reject generated artifacts.
- Materialization logic that propagates accepted outputs into authoritative SQL.

This is a deliberately conservative architecture. It enables production
deployments to attach stronger NLP/LLM and OWL services without making the core
backend depend on a specific model vendor or allowing unverifiable model output
to become authoritative automatically.

## 3. Goals

The complete Phase 2 system must satisfy these goals:

- Preserve the product invariant that automated output never gates or performs
  authoritative writes without explicit review.
- Support deterministic local operation for development, tests, and degraded
  deployments.
- Support stronger external NLP/LLM extractors through a stable HTTP contract.
- Support stronger external OWL reasoners through a stable HTTP contract.
- Persist all generated candidates and inferences with provenance, confidence,
  source context, review state, and materialization state.
- Keep extraction, reasoning, review, and materialization separable so each can
  be tested and audited independently.
- Make accepted outputs reusable by Phase 3 hypothesis lifecycle features.

## 4. Non-Goals

The Phase 2 layer does not attempt to:

- Parse raw PDFs directly into full academic paper structures.
- Trust model output as fact.
- Replace human or agent review of claims, facts, equivalences, or ontology
  axioms.
- Provide a general-purpose ontology authoring UI.
- Implement a complete OWL 2 DL reasoner in TypeScript.
- Choose a single mandatory LLM or NLP provider.
- Generate Phase 3 hypothesis briefs. Phase 2 produces inputs for that work.

## 5. Architectural Overview

The architecture is a review pipeline:

```text
Text source
  |
  v
POST /problems/{problemId}/reasoning/extract
  |
  +-- external NLP/LLM extractor if CANONICAL_EXTRACTOR_URL is set
  |
  +-- deterministic_pattern_v1 fallback otherwise
  |
  v
canonical_triple_candidates(status = pending)
  |
  v
POST /canonical-triple-candidates/{id}/resolve
  |
  +-- rejected: remain auditable, no source mutation
  |
  +-- accepted: materialize subject/predicate/object to claim or fact source row
```

```text
ontology_axioms + entity_equivalences + property_equivalences
  |
  v
POST /problems/{problemId}/reasoning/infer
  |
  +-- external OWL reasoner if OWL_REASONER_URL is set
  |
  +-- local_owl_fragment_v1 fallback otherwise
  |
  v
reasoning_inferences(status = pending)
  |
  v
POST /reasoning-inferences/{id}/resolve
  |
  +-- rejected: remain auditable, no propagation
  |
  +-- accepted equivalence: materialize to entity/property equivalence table
  |
  +-- accepted subsumption/domain/range: materialize to ontology_axioms
```

The backend owns persistence, authorization, review state transitions, and final
SQL materialization. External services own only candidate generation.

## 6. Component Boundaries

### 6.1 Application Layer

File: `src/application/reasoning/routes.ts`

Responsibilities:

- Register the four Phase 2 HTTP endpoints.
- Apply authentication, rate limiting, tenancy attachment, and RBAC.
- Validate request bodies with Zod.
- Call extractor and reasoner infrastructure ports.
- Insert generated records into pending tables.
- Enforce valid state transitions during resolve operations.
- Materialize accepted outputs into authoritative SQL tables.
- Inject OpenAPI path declarations for the reasoning endpoints.

The application layer must not contain provider-specific NLP or OWL logic.

### 6.2 Domain Extraction Layer

File: `src/domain/canonical-triples.ts`

Responsibilities:

- Define the canonical triple candidate shape.
- Provide the deterministic fallback extractor.
- Normalize predicates through canonicalization.
- Return no candidates when no supported relation marker exists.

The deterministic extractor exists for safety and testability. It is not
expected to match the recall of a production NLP/LLM extractor.

### 6.3 NLP/LLM Extractor Infrastructure Port

File: `src/infrastructure/canonical-extractor.ts`

Responsibilities:

- Read `CANONICAL_EXTRACTOR_URL`.
- Detect whether an external extractor is configured.
- POST text to the configured external extractor.
- Filter returned candidates through the candidate contract.
- Fall back to `deterministic_pattern_v1` when no external extractor is set.

This file is the integration boundary for any LLM, NLP pipeline, or model
server. The backend does not know whether the external service is OpenAI,
Anthropic, a local transformer, spaCy, a rules engine, or a hybrid pipeline.

### 6.4 OWL Reasoner Infrastructure Port

File: `src/infrastructure/owl-reasoner.ts`

Responsibilities:

- Read `OWL_REASONER_URL`.
- Detect whether an external OWL reasoner is configured.
- POST ontology axioms to the configured reasoner.
- Fall back to `local_owl_fragment_v1` when no external reasoner is set.

The local reasoner supports:

- Transitive entity subsumption.
- Transitive property subsumption.
- Longer closure chains.
- Mutual-subsumption equivalence.
- Domain propagation through subproperties.
- Range propagation through subproperties.

The local reasoner is not a complete replacement for HermiT, Pellet, ELK, or a
similar OWL reasoner.

### 6.5 Persistence Layer

Files:

- `src/generated/db/schema.ts`
- `drizzle/0003_premium_hammerhead.sql`

Responsibilities:

- Store asserted ontology axioms.
- Store pending, accepted, and rejected canonical triple candidates.
- Store pending, accepted, and rejected reasoning inferences.
- Enforce confidence ranges.
- Enforce uniqueness for ontology axioms and reasoning inferences.
- Maintain indexes for problem, source, type, subject, and review status.

## 7. Public HTTP API

All Phase 2 endpoints require authenticated write access. The allowed roles are
`researcher` and `admin`.

### 7.1 Extract Canonical Triples

Endpoint:

```http
POST /problems/{problemId}/reasoning/extract
```

Operation ID:

```text
ExtractCanonicalTriples
```

Request body:

```json
{
  "sourceTable": "claims",
  "sourceId": "claim_123",
  "statement": "General relativity explains Mercury perihelion precession.",
  "extractionMethod": "optional_override"
}
```

Fields:

- `sourceTable`: optional, defaults to `raw_text`.
- `sourceId`: optional source row identifier.
- `statement`: required source text.
- `extractionMethod`: optional override for persisted method label.

Response:

```json
{
  "items": [
    {
      "id": "candidate_id",
      "problemId": "problem_id",
      "sourceTable": "claims",
      "sourceId": "claim_123",
      "statement": "General relativity explains Mercury perihelion precession.",
      "subject": "General relativity",
      "predicate": "explains",
      "object": "Mercury perihelion precession",
      "confidence": "0.76",
      "extractionMethod": "deterministic_pattern_v1",
      "rationale": "explicit relation verb",
      "sourceSpan": "General relativity explains Mercury perihelion precession.",
      "status": "pending"
    }
  ],
  "count": 1
}
```

Behavior:

- Calls `extractCanonicalTriples(statement)`.
- Inserts one `canonical_triple_candidates` row per valid candidate.
- Returns `201`.
- Does not mutate claims, facts, equivalences, or ontology axioms.

Idempotency requirement (REQUIRED; implemented):

- Extraction must be de-duplicated. Re-POSTing the same statement, or an external
  extractor returning the same triple across stochastic calls, MUST NOT create a
  second `pending` row for an existing `(problem_id, source_table, source_id,
  subject, predicate, object)`. Without this, the review queue — the system's only
  safety gate and its bottleneck — fills with duplicates.
- Enforce with a uniqueness constraint or content-hash on that tuple, and
  upsert-on-extract (return the existing pending row instead of inserting).
- **Current enforcement:** `canonical_triple_candidates` has a uniqueness
  constraint on the canonical tuple and the extract handler returns an existing
  pending row instead of inserting a duplicate. Route behavior tests pin this
  review-queue invariant.

### 7.2 Resolve Canonical Triple Candidate

Endpoint:

```http
POST /canonical-triple-candidates/{id}/resolve
```

Operation ID:

```text
ResolveCanonicalTripleCandidate
```

Request body:

```json
{
  "outcome": "accepted",
  "reviewedByAgentId": "agent_123",
  "note": "Looks correct."
}
```

Allowed outcomes:

- `accepted`
- `rejected`

Behavior:

- Loads the candidate by ID.
- Requires the candidate to be `pending`.
- Records reviewer, review time, outcome, and optional note.
- If outcome is `rejected`, no source row is changed.
- If outcome is `accepted` and `sourceTable` is `claims`, updates the source
  claim's `subject`, `predicate`, and `object`.
- If outcome is `accepted` and `sourceTable` is `facts`, updates the source
  fact's `subject`, `predicate`, and `object`.
- If outcome is `accepted` for another `sourceTable`, records acceptance but
  does not materialize into a source table.

Concurrency and history requirements (REQUIRED; implemented):

- The materializing update MUST be an optimistic-concurrency compare-and-set: it
  reads the source row's `version`, applies the triple only if the version is
  unchanged, and bumps it — so two candidates accepted concurrently against the
  same claim cannot silently lose-update. On a version mismatch, return
  `version_conflict` (409) and leave the candidate `pending`.
- Materialization overwrites authoritative `subject`/`predicate`/`object`. The
  **prior** values MUST be written to history (`claim_audit_log`, with the
  reviewing agent and the candidate id) before they are overwritten. A provenance
  system may not discard authoritative state without a trail.
- **Current enforcement:** accepted claim/fact materialization compares the
  candidate's source-version snapshot with the live source row and uses a
  compare-and-set update. Version conflicts return `version_conflict` and leave
  the candidate pending. Claim materialization writes the prior triple to
  `claim_audit_log` with the reviewing agent and candidate id before overwrite.
  Route behavior tests pin both the history trail and concurrent-accept behavior.

### 7.3 Run Reasoning Inference

Endpoint:

```http
POST /problems/{problemId}/reasoning/infer
```

Operation ID:

```text
RunReasoningInference
```

Behavior:

- Loads `ontology_axioms` for the problem.
- Loads curated `entity_equivalences` for the problem and maps them into
  `entity_equivalence` axiom inputs.
- Loads curated `property_equivalences` for the problem and maps them into
  `property_equivalence` axiom inputs.
- Calls `runOwlReasoner(axioms)`.
- Inserts non-duplicate pending rows into `reasoning_inferences`.
- Returns `201` with inserted inferences.

Response:

```json
{
  "reasoner": "local_owl_fragment_v1",
  "items": [
    {
      "id": "inference_id",
      "problemId": "problem_id",
      "inferenceType": "entity_subsumption",
      "subject": "Mercury",
      "predicate": "subclass_of",
      "object": "Body",
      "confidence": "0.80",
      "reasoner": "local_owl_fragment_v1",
      "explanation": "Mercury subclass_of Planet; Planet subclass_of Body",
      "supportingAxiomIds": ["a1", "a2"],
      "status": "pending"
    }
  ],
  "count": 1
}
```

### 7.4 Resolve Reasoning Inference

Endpoint:

```http
POST /reasoning-inferences/{id}/resolve
```

Operation ID:

```text
ResolveReasoningInference
```

Request body:

```json
{
  "outcome": "accepted",
  "reviewedByAgentId": "agent_123",
  "note": "Supported by the listed axioms."
}
```

Behavior:

- Loads the inference by ID.
- Requires the inference to be `pending`.
- Records reviewer, review time, outcome, and optional note.
- If rejected, does not propagate.
- If accepted and type is `entity_equivalence`, creates an
  `entity_equivalences` row.
- If accepted and type is `property_equivalence`, creates a
  `property_equivalences` row.
- If accepted and type is any non-`shacl_violation` ontology inference, creates
  an `ontology_axioms` row.
- Records `propagatedToTable` and `propagatedToId` when propagation occurs.

## 8. External NLP/LLM Extractor Contract

The backend calls the external extractor only when `CANONICAL_EXTRACTOR_URL` is
set.

### 8.1 Request

```http
POST {CANONICAL_EXTRACTOR_URL}
Content-Type: application/json
Accept: application/json
```

Body:

```json
{
  "statement": "General relativity explains Mercury perihelion precession."
}
```

### 8.2 Response

```json
{
  "candidates": [
    {
      "subject": "General relativity",
      "predicate": "explains",
      "object": "Mercury perihelion precession",
      "confidence": 0.91,
      "rationale": "The sentence explicitly states an explanatory relation.",
      "sourceSpan": "General relativity explains Mercury perihelion precession."
    }
  ]
}
```

Candidate rules:

- `subject` is required and must be a non-empty string.
- `predicate` is required and must be a non-empty string.
- `object` is optional and, when present, must be a string.
- `confidence` is required and must be between `0` and `1`.
- `rationale` is required and must be a string.
- `sourceSpan` is required and must be a string.

Invalid candidates are filtered out by the backend. A partially invalid response
can still produce valid persisted candidates if at least one candidate satisfies
the contract.

### 8.3 Extractor Quality Requirements

A production NLP/LLM extractor should:

- Prefer precision over recall.
- Produce no candidate when the text does not support a relation.
- Preserve source wording in `sourceSpan`.
- Use stable predicate names where possible.
- Avoid collapsing speculative claims into facts.
- Preserve hedging and uncertainty in `rationale`.
- Assign lower confidence to ambiguous or long-distance relations.
- Avoid inventing entities that do not appear in or directly follow from the
  source statement.

### 8.4 Provider Service Architecture

The external extractor service is a small, independently deployable HTTP service
implemented by `src/external-services/canonical-extractor-service.ts`. It serves
the backend extractor contract at `POST /` and `POST /extract` and keeps the
same internal shape recommended for production providers:

```text
HTTP adapter
  |
  v
request validator
  |
  v
source text segmenter
  |
  v
provider adapter or local model adapter
  |
  v
candidate normalizer
  |
  v
contract validator
  |
  v
JSON response
```

The default adapter uses `deterministic_pattern_v1`; production deployments can
replace it with one of the SDK-free HTTP adapters in
`src/external-services/provider-adapters.ts`, a local transformer adapter,
traditional NLP parser adapter, or hybrid rules-plus-model adapter. The shipped
HTTP adapters cover OpenAI, Anthropic, and Ollama and remain inside the
standalone external-service layer. The service validates requests before adapter
execution, caps input/output size, normalizes candidates, filters
contract-invalid output, and returns only:

```json
{
  "candidates": []
}
```

Provider adapters may include:

- Hosted LLM adapter, currently OpenAI Responses API or Anthropic Messages API.
- Local Ollama `/api/generate` adapter.
- Local transformer adapter.
- Traditional NLP parser adapter.
- Hybrid rules-plus-model adapter.

The adapter must hide provider-specific prompts, credentials, rate limits, and
retry behavior from the Problem Studio backend.

The external service may select a built-in provider adapter with:

| Variable | Meaning |
|----------|---------|
| `CANONICAL_EXTRACTOR_PROVIDER` | `openai`, `anthropic`, or `ollama` |
| `CANONICAL_EXTRACTOR_MODEL` | Provider model name |
| `CANONICAL_EXTRACTOR_BASE_URL` | Optional provider-compatible base URL |
| `OPENAI_API_KEY` | OpenAI bearer token, external service only |
| `ANTHROPIC_API_KEY` | Anthropic API key, external service only |
| `OLLAMA_API_KEY` | Optional Ollama-compatible bearer token, external service only |

These variables are intentionally external-service configuration. The main
backend must continue to know only `CANONICAL_EXTRACTOR_URL` and
`OWL_REASONER_URL`.

### 8.5 Suggested Prompt Contract

If the external service uses an LLM, its prompt should enforce:

- Output JSON only.
- Use the exact response schema.
- Extract only relations directly supported by the input.
- Return an empty `candidates` array when uncertain.
- Include a short rationale for each candidate.
- Quote or copy the relevant source span.
- Keep confidence calibrated to extraction certainty, not truth certainty.

Truth is not decided by extraction. The candidate only says that the text
appears to assert a relation.

### 8.6 Provider Fixture Gate

`src/external-services/provider-fixtures.ts` defines the first golden fixture
pack for external canonical extractors. The gate verifies:

- deterministic representative scientific prose extraction;
- empty output for prose without an explicit relation marker;
- backend candidate-contract validity;
- source-span faithfulness;
- confidence calibration bands for known patterns.

Any stochastic extractor must pass this fixture gate before production
enablement. The gate is intentionally small and deterministic today; it is the
place to add provider-specific prompt, JSON-validity, hallucination-resistance,
empty-output, calibration, and source-span fixtures as the external service
matures.

## 9. Deterministic Extractor

Name:

```text
deterministic_pattern_v1
```

Supported patterns:

| Pattern | Predicate | Rationale |
|---------|-----------|-----------|
| `X is a Y`, `X is an Y`, `X are the Y` | `is_a` | copular type assertion |
| `X is Y`, `X are Y` | `is` | copular assertion |
| `X causes Y` | `causes` | explicit relation verb |
| `X caused by Y` | `caused_by` | explicit relation verb |
| `X supports Y` | `supports` | explicit relation verb |
| `X refutes Y` | `refutes` | explicit relation verb |
| `X implies Y` | `implies` | explicit relation verb |
| `X depends on Y` | `depends_on` | explicit relation verb |
| `X contradicts Y` | `contradicts` | explicit relation verb |
| `X extends Y` | `extends` | explicit relation verb |
| `X confirms Y` | `confirms` | explicit relation verb |
| `X explains Y` | `explains` | explicit relation verb |
| `X has Y`, `X have Y`, `X had Y` | `has` | possession/property assertion |

Confidence values are hard-coded by pattern family:

- `is_a`: `0.72`
- `is`: `0.68`
- explicit relation verb: `0.76`
- `has`: `0.66`

Unsupported prose returns no candidates.

## 10. External OWL Reasoner Contract

The backend calls the external reasoner only when `OWL_REASONER_URL` is set.
`src/external-services/owl-reasoner-service.ts` implements the standalone wrapper
service for this contract at `POST /` and `POST /reason`. Its default adapter is
the built-in `local_owl_fragment_v1`; production deployments can replace the
adapter with a HermiT, Pellet, ELK, or equivalent service adapter. The wrapper
validates axiom inputs before adapter execution, caps axiom and inference counts,
filters invalid adapter outputs, and returns only the contract response shape.

### 10.1 Request

```http
POST {OWL_REASONER_URL}
Content-Type: application/json
Accept: application/json
```

Body:

```json
{
  "axioms": [
    {
      "id": "a1",
      "axiomType": "entity_subsumption",
      "subject": "Mercury",
      "predicate": "subclass_of",
      "object": "Planet",
      "confidence": 0.9
    }
  ]
}
```

Allowed axiom types:

- `entity_equivalence`
- `property_equivalence`
- `entity_subsumption`
- `property_subsumption`
- `domain`
- `range`
- `disjoint_with`

### 10.2 Response

```json
{
  "inferences": [
    {
      "inferenceType": "entity_subsumption",
      "subject": "Mercury",
      "predicate": "subclass_of",
      "object": "Body",
      "confidence": 0.8,
      "explanation": "Mercury subclass_of Planet; Planet subclass_of Body",
      "supportingAxiomIds": ["a1", "a2"]
    }
  ]
}
```

Allowed inference types:

- `entity_equivalence`
- `property_equivalence`
- `entity_subsumption`
- `property_subsumption`
- `domain`
- `range`
- `shacl_violation`

External reasoners should return only inferences not already asserted when they
can determine that from the input. The backend also deduplicates persisted
inferences by `(problem_id, inference_type, subject, predicate, object)`.

## 11. Local OWL Fragment

Name:

```text
local_owl_fragment_v1
```

The local fragment supports a bounded, deterministic inference set:

### 11.1 Entity Subsumption Closure

Given:

```text
A subclass_of B
B subclass_of C
```

Infer:

```text
A subclass_of C
```

The implementation computes longer chains, not only two-hop paths.

### 11.2 Property Subsumption Closure

Given:

```text
p subproperty_of q
q subproperty_of r
```

Infer:

```text
p subproperty_of r
```

### 11.3 Mutual Subsumption Equivalence

Given:

```text
A subclass_of B
B subclass_of A
```

Infer:

```text
A same_as B
```

The same pattern applies to properties using `equivalent_property`.

### 11.4 Domain and Range Propagation

Given:

```text
p subproperty_of q
q domain C
```

Infer:

```text
p domain C
```

The same pattern applies to range constraints.

## 12. Data Model

### 12.1 `ontology_axioms`

Stores asserted or accepted ontology assertions.

Important columns:

- `id`
- `problem_id`
- `axiom_type`
- `subject`
- `predicate`
- `object`
- `confidence`
- `rationale`
- `asserted_by_agent_id`
- `created_at`
- `version`

Uniqueness:

```text
(problem_id, axiom_type, subject, predicate, object)
```

### 12.2 `canonical_triple_candidates`

Stores advisory extraction outputs.

Important columns:

- `id`
- `problem_id`
- `source_table`
- `source_id`
- `statement`
- `subject`
- `predicate`
- `object`
- `confidence`
- `extraction_method`
- `rationale`
- `source_span`
- `status`
- `reviewed_by_agent_id`
- `reviewed_at`
- `review_note`
- `applied_at`
- `created_at`
- `version`

Review statuses:

- `pending`
- `accepted`
- `rejected`

### 12.3 `reasoning_inferences`

Stores advisory reasoner outputs.

Important columns:

- `id`
- `problem_id`
- `inference_type`
- `subject`
- `predicate`
- `object`
- `confidence`
- `reasoner`
- `explanation`
- `supporting_axiom_ids`
- `status`
- `propagated_to_table`
- `propagated_to_id`
- `reviewed_by_agent_id`
- `reviewed_at`
- `review_note`
- `created_at`
- `version`

Uniqueness:

```text
(problem_id, inference_type, subject, predicate, object)
```

## 13. Review and State Transitions

Generated artifacts must follow this lifecycle:

```text
pending -> accepted
pending -> rejected
```

No other transition is valid.

Accepted extraction candidates may materialize only to supported source tables:

- `claims`
- `facts`

Accepted inferences may materialize to:

- `entity_equivalences`
- `property_equivalences`
- `ontology_axioms`

Rejected artifacts remain in their candidate or inference table for audit.

## 14. Authorization and Safety

All Phase 2 operations are write operations. They require:

- Authentication.
- Rate limiting.
- Tenant attachment.
- RBAC authorization.
- Role `researcher` or `admin`.

Safety invariants:

- External services cannot write directly to Problem Studio storage.
- Extractor output is schema-filtered before persistence.
- Reasoner output is persisted as pending before propagation.
- Review endpoints reject already-resolved records.
- Confidence values must be in `[0, 1]`.
- Accepted output records who reviewed the artifact.
- Materialized output records where possible maintain a link back through
  candidate or inference review metadata.

### 14.1 Quality-attribute scenarios

Vague NFRs ("must be safe", "must be reliable") are not engineering inputs. The
two attributes most at risk get concrete scenarios (SEI template):

**External extractor failure (availability ↔ correctness).**
Source: external NLP service · Stimulus: returns 5xx / times out · Environment:
production, provider degraded · Artifact: extract endpoint · Response: fails closed
with a typed error, OR falls back only if the caller opted in (labeled), and a
failed-attempt record is persisted · **Measure:** 100% of failures are either
fail-closed or explicitly-opted-in; p99 added latency from a hung provider ≤ the
configured timeout (target: ≤ 5 s), never unbounded.

**Review under load (safety/correctness ↔ throughput).**
Source: bulk extraction run · Stimulus: many candidates queued in one problem ·
Environment: peak · Artifact: review queue + candidate table · Response: duplicates
suppressed; reviewer sees a deduped, confidence-ranked queue · **Measure:**
duplicate `pending` candidates = 0; per-reviewer accept-rate and confidence-band
distribution are observable (§16) so rubber-stamping is detectable.

### 14.2 Prompt-injection threat model

This is a genuinely new vulnerability class for this layer (indirect prompt
injection; cf. Greshake et al., 2023 — *verify independently*), because the
extractor ingests untrusted research text and an accepted candidate **overwrites**
an authoritative claim/fact triple.

- **Untrusted input:** the `statement` text sent to extraction (and anything an
  external extractor returns).
- **Blast radius:** a crafted source statement can manufacture a plausible
  candidate that, if accepted, mutates an authoritative record. The human review
  gate is the *only* containment — which is exactly why review-quality controls
  (§14.1, §16) are safety controls, not nice-to-haves.
- **Containment / limits of authority:** external services can never write storage
  (already enforced); candidate text and `sourceSpan` MUST be carried to the review
  UI as tainted (provenance highlighting, diff against the claim's current triple
  per §7.2 history); high-impact materializations SHOULD require more than a single
  rushed accept. Confidence thresholds MAY gate what surfaces, but confidence is
  extraction certainty, not truth (§8.5) — it is a triage aid, not a safety control.

## 15. Error Handling

Expected errors:

- Invalid request body: `validation_failed`.
- Missing candidate or inference: `not_found`.
- Resolving non-pending candidate or inference: `invalid_state_transition`.
- Missing source claim or fact during accepted candidate materialization:
  `not_found`.
- External extractor non-2xx response: extractor failure.
- External reasoner non-2xx response: reasoner failure.

### 15.1 External-service failure semantics (DECIDED)

The prior draft left this open. It is now decided (see P2-1 below), because an
undecided failure mode on a write path is itself the defect.

**Decision:** on an external extractor/reasoner failure (non-2xx, timeout, or
transport error):

1. **Fail closed by default** — return a typed failure; do not silently downgrade
   to the deterministic extractor, because a silent recall collapse is
   indistinguishable from "the text supported no relation" and corrodes the eval
   signal.
2. **Caller-opt-in fallback** — a per-request flag (e.g. `allowDeterministicFallback: true`)
   may downgrade to `deterministic_pattern_v1` / `local_owl_fragment_v1`. When it
   does, the persisted `extractionMethod` / `reasoner` MUST record the fallback so
   reviewers and metrics can tell strong from weak extraction.
3. **Always persist a failed-attempt record** so failures are auditable and
   observable (§16), not just thrown.
4. Every external call MUST be wrapped in a **bounded timeout + circuit breaker**
   and the input/output bounds of §17 — a slow or flapping provider must not block
   the request thread unboundedly (§18 #7).

**Current behavior:** external extractor and reasoner calls fail closed by
default, support labeled per-request fallback (`allowDeterministicFallback` /
`allowLocalFallback`), record failed attempts through the route outbox path, and
are bounded by timeout, circuit breaker, input-size, and output-count controls.
External-service metrics record success, failure, input rejection, circuit-open
events, latency, output counts, and filtered extractor outputs without logging
raw source text by default.

```markdown
# P2-1: External reasoning-service failure semantics
- Status: accepted
- Date: 2026-06-04

## Context
§15 left external extractor/reasoner failure handling undecided on a write path
whose value depends on output trustworthiness. Quality attributes in tension:
availability vs correctness/safety vs operability.

## Options considered
- A. Fail-closed (throw). Pros: no silent quality drop; simplest. Cons: writes
     fail during a provider outage. Cost: low.
- B. Auto-fallback to deterministic. Pros: stays available. Cons: silent recall
     collapse; reviewers cannot tell strong from weak; poisons the eval signal.
- C. Persist failed attempt + bounded retry. Pros: auditable, available-ish.
     Cons: more moving parts.

## Decision
Fail-closed by default (A), with explicit per-request opt-in fallback (B) that is
labeled on the persisted record, and always persist a failed-attempt record (C),
behind a bounded timeout + circuit breaker.

## Consequences
- Positive: default never degrades quality silently; fallback is a visible,
  caller-owned choice; failures are observable.
- Negative: callers must handle a failure status; one extra config surface.
- Neutral: depends on the timeout/breaker work (backlog #7).

## Compliance / verification
A test asserts: provider 5xx → typed failure by default; opt-in flag → labeled
deterministic candidates; a failed-attempt record exists in both cases.
```

## 16. Observability Requirements

A complete production layer should add structured observability for:

- Extract requests by problem, source table, method, and candidate count.
- External extractor latency, failures, and filtered candidate count.
- Inference requests by problem, reasoner, axiom count, and inference count.
- External reasoner latency and failures.
- Review decisions by reviewer, outcome, artifact type, and confidence band.
- Materialization success and failure.
- Duplicate inference suppression count.

Metrics should not log raw statements by default. Raw source text may contain
sensitive or unpublished research content.

## 17. Security and Privacy Requirements

External NLP/LLM extractors and reasoners must be treated as data processors.

Production deployments must define:

- Which statements may be sent to external services.
- Whether source text contains confidential or unpublished work.
- Provider retention and training policies.
- Request timeout limits.
- Maximum statement size.
- Maximum candidates per statement.
- Maximum axioms per reasoner request.
- Audit logging policy.
- Secrets management for provider credentials.

The backend should never pass bearer tokens, tenant internals, or database
credentials to external extraction or reasoner services.

## 18. Completeness Gaps

The current implementation is a sound scaffold, but a complete production system
needs these additions. **Not all are equal.** Three are **P0** because they stand
between a *documented* safety model and an *enforced* one — until they land, the
core invariants of §7/§13/§14 are asserted only by this document, not by the
running system:

- **P0 — #5 (behavioral tests):** implemented for the route-level extraction,
  candidate resolve, inference, propagation, duplicate suppression, external
  failure, fallback, and audit-history behavior that protects the review gate.
- **P0 — #13 (materialization OCC + history):** implemented for claim/fact
  source updates, with claim prior triples written to `claim_audit_log` (§7.2).
- **P0 — #14 (candidate idempotency):** implemented with DB uniqueness and
  upsert-on-extract behavior for duplicate `pending` candidates (§7.1).
- **P1 — #4 (eval harness):** initial golden fixture/calibration gate implemented
  for the canonical extractor; expand the fixture pack as real provider traffic
  appears.
- **P1 — #7 (operational controls) + #1/#2 (external services):** implemented as
  standalone service builders with request/output bounds; external deployments
  must mirror these limits at ingress before any hosted model is wired (§15).
- **P2 — #3, #6, #8, #9, #10, #11, #12:** real, but deferrable polish.

1. External extractor service implementation:
   **Implemented** in `src/external-services/canonical-extractor-service.ts`.
   Deploy it as the NLP/LLM extraction service that satisfies the contract in
   section 8, replacing the deterministic default adapter with the chosen
   provider adapter when ready.
2. External reasoner service implementation:
   **Implemented** in `src/external-services/owl-reasoner-service.ts`. Deploy it
   as the HermiT, Pellet, ELK, or equivalent wrapper that satisfies the contract
   in section 10, replacing the local default adapter when ready.
3. Provider-level test fixtures:
   **Implemented** in `src/external-services/provider-fixtures.ts` with the
   initial golden fixture pack for representative scientific prose and
   unsupported prose.
4. Prompt and calibration tests:
   If an LLM is used, test JSON validity, hallucination resistance, empty-output
   behavior, confidence calibration, and source-span faithfulness.
5. Route behavior integration tests:
   Add database-backed tests for extraction, resolve, inference, and propagation
   behavior outside the sandbox environment that blocks loopback listeners.
6. OpenAPI schema specificity:
   Replace loose `additionalProperties` OpenAPI request/response schemas with
   explicit schemas for candidate and inference operations.
7. Operational controls:
   Backend external calls enforce timeouts, circuit breakers, maximum statement
   size, maximum axiom count, maximum candidate count, and maximum inference
   count. External service deployments must mirror those limits at their own
   ingress.
8. Observability:
   Add metrics and structured logs for the events listed in section 16.
9. Drift checks:
   Add a check that verifies Drizzle schema, SQL migration, OpenAPI paths, and
   docs remain aligned.
10. Review UI:
   Add frontend affordances for reviewing candidates and inferences.
11. Provenance strengthening:
   Link materialized records back to their source candidate or inference more
   explicitly where downstream APIs need traceability.
12. Phase 3 bridge:
   Expose accepted triples, ontology axioms, and reviewed inferences as inputs
   to generativeness scoring, child hypothesis identification, and the Next
   Researcher brief.
13. Materialization concurrency + history (P0):
   Make the accept→source-update an optimistic compare-and-set on the source
   `version` (return `version_conflict` on mismatch), and write the prior
   `subject`/`predicate`/`object` to `claim_audit_log` before overwriting (§7.2).
14. Candidate idempotency (P0):
   Add a uniqueness/content-hash on `(problem_id, source_table, source_id,
   subject, predicate, object)` for `canonical_triple_candidates` and
   upsert-on-extract so re-extraction does not flood the review queue (§7.1).

## 19. Acceptance Criteria

The Phase 2 layer is complete when:

- `POST /problems/{problemId}/reasoning/extract` can use both deterministic and
  external extractor modes.
- `POST /canonical-triple-candidates/{id}/resolve` correctly accepts, rejects,
  and materializes supported source rows.
- `POST /problems/{problemId}/reasoning/infer` can use both local and external
  reasoner modes.
- `POST /reasoning-inferences/{id}/resolve` correctly accepts, rejects, and
  propagates supported inference types.
- All generated artifacts are auditable and review-gated.
- Invalid external extractor candidates are rejected or filtered.
- Duplicate reasoning inferences are not persisted.
- **Duplicate canonical-triple candidates are not persisted (§7.1).**
- **Accepting a candidate uses optimistic concurrency on the source `version` and
  writes the prior triple to history before overwriting (§7.2).**
- **External-service failure follows §15: fail-closed by default, labeled opt-in
  fallback, failed-attempt record persisted, bounded by timeout + breaker.**
- Confidence constraints are enforced.
- Build and focused backend tests pass.
- Database-backed route behavior tests pass in an environment with a real
  Postgres-compatible database.
- OpenAPI documents the concrete request and response shapes.
- Operational limits and observability are in place for external services.

## 20. Verification Commands

Focused verification currently used for this layer:

```bash
npm run build
```

```bash
npx vitest run \
  test/unit/canonical-triples.test.ts \
  test/unit/canonical-extractor.test.ts \
  test/unit/owl-reasoner.test.ts \
  test/external-services/canonical-extractor-service.test.ts \
  test/external-services/owl-reasoner-service.test.ts \
  test/external-services/provider-fixtures.test.ts \
  test/crud/entities.zod.test.ts \
  test/crud/registration.test.ts \
  test/routes/reasoning.routes.test.ts
```

The service/fixture slice can also be run directly:

```bash
npm run test:phase2-services
```

The conservative NLP/LLM architecture guard verifies that the backend remains
provider-neutral: no embedded LLM/provider SDK dependencies or imports, no model
hook env vars beyond `CANONICAL_EXTRACTOR_URL` / `OWL_REASONER_URL` in the main
backend, and no mounting of standalone external service builders into the main
backend app. Provider credentials are permitted only under
`src/external-services/**`.

```bash
npm run check:nlp-architecture
```

Whitespace and patch hygiene:

```bash
git diff --check
```

The full `npm test` route harness may require execution outside restricted
sandboxes if the test environment needs to bind loopback ports.

## 21. Implementation Backlog

Recommended next implementation order:

1. Add frontend review surfaces.
2. Feed accepted artifacts into Phase 3 hypothesis lifecycle features.
3. Extend drift checks if future migrations or OpenAPI exports change the
   reasoning contract.

## 22. Design Principle

The core rule for this layer is:

```text
Models and reasoners may propose. Reviewers decide. SQL records what happened.
```

Any future implementation that bypasses this rule is outside the Phase 2 safety
model and must be treated as a separate product decision.
