---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code (schema-designer skill)"
  date: "2026-06-04"
---

# Problem Studio — frame_core Reconciliation (v2.0.0)

> **⏳ HISTORICAL (superseded 2026-06-04).** This records the one-time
> `new_model → frame_core` reconciliation (v2.0.0) — accurate as a record of *that
> event*, but it describes a **pre-DM** schema. The current model is the FRAME
> data model: `frame_core` has since adopted DM-1…DM-7 (2-D claim state, clauses,
> verdicts, constructions/obstructions, watch/observation). For the *current*
> model see [frame-adoption-plan.md](./frame-adoption-plan.md),
> `static/refs/schemas/frame-schema.ts`, and the live schema `src/generated/db/schema.ts`.
> Read this only for the reconciliation history.

> **Disclaimer**
>
> This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../../DISCLAIMER.md).
> > No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of error.
Absence of output verification is a design defect, not a runtime bug. All LLM
output must be treated as untrusted and validated explicitly.

## Directive

Per operator decision (2026-06-04): **`src/generated/db/schema.ts` (the `frame_core`
schema) is the source of
truth**; the previously-discarded frame_core pieces are reinstated; and **the API
surface must reflect the new tables**. Three follow-up decisions:

The `src/generated` directory name is historical. It does not mark a
tooling-ownership boundary, and the canonical schema must not be replaced by
automation without operator review.

| Fork | Decision |
|------|----------|
| Idempotency / tenancy (absent from frame_core) | **Keep as infrastructure** — `idempotency_keys` + tenant scoping preserved; middleware unbroken. |
| Spec workflow tables (studios/sessions/problem_fragments/questions) | **Keep alongside** — union of both domains. |
| API scope | **Full CRUD for all tables.** |

This supersedes the earlier "augment" approach (the `src/infrastructure/db/augmentation.ts`
module and its migration were removed).

## What changed

### 1. Canonical schema — `src/generated/db/schema.ts` (operator-owned SoT)

- **Reshaped to frame_core** (reinstated columns/enums): `problems` (+`description`),
  `claims` (agentId, dual confidence, structured provenance, `claim_lifecycle_status`
  5-state, supersession + CHECKs), `facts` (claimId, `fact_truth_value`, authority).
- **Added frame_core tables (12):** `agents`, `works`, `quotations`, `evidence`,
  `citations`, `verifications`, `findings`, `claim_resolutions`,
  `fact_relationships`, `disputes`, `claim_corrections`, `claim_audit_log`.
- **Reinstated enums (14 pgEnums)** with frame_core's exact labels (hyphens
  preserved), incl. `claim_kind` (8), `claim_lifecycle_status` (5),
  `confidence_level` (speculative/low/moderate/high/verified),
  `provenance_source_type`, `work_kind`, `citation_kind`, `evidence_kind`, etc.
- **Kept alongside (spec, unchanged):** `studios`, `sessions`, `problem_fragments`,
  `questions`, `sources`.
- **Preserved infrastructure:** `idempotency_keys`.
- **Added Phase 2 reasoning tables:** `ontology_axioms`,
  `canonical_triple_candidates`, and `reasoning_inferences`.
- New tables use DB-level integrity (FK + CHECK + pgEnum); kept-spec tables retain
  their app-level integrity to avoid breaking live endpoints. Naming: camelCase
  Drizzle property → snake_case DB column (wire/Zod stay camelCase).

### 2. API surface — full CRUD for every frame_core entity

New layer in the `src/application` extension zone:

| File | Role |
|------|------|
| [entities.ts](../../src/application/crud/entities.ts) | Zod create/update schemas + registry for all 46 entities. Enum values read from the Drizzle `pgEnum.enumValues` (no drift). |
| [factory.ts](../../src/application/crud/factory.ts) | Generic CRUD handlers with **real Drizzle persistence**, reusing the production middleware chain (authenticate → rateLimit → attachTenant → idempotency → validate → authorize → persist). |
| [register.ts](../../src/application/crud/register.ts) | Registers `POST /{r}`, `GET /{r}`, `GET /{r}/:id`, `PATCH /{r}/:id`, `DELETE /{r}/:id` for every entity; registers RBAC policies (writers researcher\|admin, readers also viewer); injects OpenAPI paths. |

Wired into `buildApp()` after `registerRoutes()`. The plain create/get for
`problems`/`claims`/`facts` moved **from the echo handlers to the CRUD layer**
(those 6 routes were removed from `router.ts` to avoid duplicate-path collisions;
the handler files remain on disk). Resource paths: `problems`, `agents`, `claims`,
`works`, `quotations`, `evidence`, `citations`, `verifications`, `findings`,
`facts`, `claim-resolutions`, `fact-relationships`, `disputes`, `claim-corrections`,
`claim-audit-log`.

This also closes the original audit finding: the CRUD endpoints **persist and read
back** real rows, unlike the echo command handlers.

## Migrations

The canonical schema is the source of truth; the SQL under `drizzle/` is derived.
At the time of this reconciliation the original baseline reflected the **old** spec
schema and was stale; it has since been regenerated. The current baseline is
`drizzle/0000_funny_corsair.sql`, with the FRAME DM migrations `0004`–`0008` on top.
To regenerate from the canonical schema:

```bash
npm install
# pre-deploy clean baseline (no live data):
rm -rf drizzle/0000_*.sql drizzle/meta
npm run db:generate     # emits a fresh baseline from the canonical schema
npm run db:migrate
```

If a database is already deployed, instead run `npm run db:generate` without
removing the journal — drizzle-kit emits an ALTER migration (reshape
problems/claims/facts + create the new tables/enums).

## Data classification (Rule 23 — PII)

`agents` introduces PII (the spec reported zero). Mask in logs (the existing
`redact()` / pino path) and scope by access control:

| Column | Class |
|--------|-------|
| `agents.email`, `agents.organization`, `agents.notes` | PII / personal |
| `agents.credentials` (jsonb) | PII / sensitive |

Wire into `src/generated/piiRegistry.ts` before agents are persisted in production.

## Known limitations (surfaced, not hidden — PALS's LAW)

1. **Claim transition commands were REMOVED** (2026-06-04). The spec lifecycle
   engine (`_claimLifecycle.ts`) and its six commands (`SubmitClaimForVerification`,
   `VerifyClaim`, `ContestClaim`, `RefuteClaim`, `SupersedeClaim`, `RetractClaim`)
   were deleted: their state vocabulary (`proposed`/`under_verification`/`verified`/
   `contested`/`retracted`) and the `claim.verifications` column do not exist under
   frame_core, so they were both compile- and runtime-broken. **Claim state is now
   the `claim_lifecycle_status` column (`asserted`/`assumed`/`proven`/`refuted`/
   `superseded`), changed via `PATCH /claims/:id` (CRUD), with history recorded in
   `claim_audit_log`.** Also removed (superseded by CRUD): the legacy
   `CreateProblem`/`ProposeClaim`/`CreateFact` create and `GetProblem`/`GetClaim`/
   `GetFact` read handlers. A frame_core-native *guarded* transition endpoint (e.g.
   `POST /claims/:id/transition` enforcing the 5-state machine + writing the audit
   log) is available as follow-up if transition guards are wanted back.
2. **Tests — RESOLVED.** The stale lifecycle/transition route+unit tests were
   deleted, and the integration tests rewritten to frame_core shapes. The full
   suite is green (`npx vitest run` → 264 passing), `tsc` is clean, and the
   coverage gate passes.
3. **`types.ts` still describes the old Problem/Claim/Fact shapes** — now consumed
   only by the kept-alongside workflow handlers' sibling schemas. The CRUD layer
   uses its own Zod (`entities.ts`). Updating those shapes is follow-up work.
4. **Test harness — RESOLVED.** `test/_helpers/httpHarness.ts` now builds the
   pg-mem schema from Drizzle metadata (`getTableColumns`/`getSQLType`), so
   pgEnum, numeric, array, timestamptz columns and literal defaults are created
   faithfully — full HTTP+persistence CRUD and event-relay tests run on pg-mem
   with no real Postgres required.
5. **OpenAPI `/docs` snapshot.** `/openapi.json` reflects the CRUD endpoints
   (live object); `@fastify/swagger` static mode may snapshot before injection —
   the authoritative document at `/openapi.json` is correct.

### OpenAPI schemas are fully specified (no empty stubs)

Every CRUD entity now publishes three real component schemas derived from the
source of truth (the Zod entity schemas via `z.toJSONSchema` + the Drizzle
columns): `<Name>` (read/response), `<Name>Create` (POST body), `<Name>Update`
(PATCH body) — with every field, type, closed enum, and constraint. This
replaced the former generic `{type:object}` placeholders. Registration also
**prunes the removed claim-transition operations** (`/claims/{id}/{submit,verify,
contest,refute,supersede,retract}` + their command schemas) so the served
document advertises no phantom endpoints. Asserted in
[test/crud/registration.test.ts](../../test/crud/registration.test.ts).

### Event relay (no stubs)

The former logger-only outbox and no-op webhook worker are now fully implemented:
`events_outbox` / `webhook_subscriptions` / `webhook_deliveries` tables;
`enqueueEvent` persists; the worker signs + POSTs to matching subscriptions with
retry and per-attempt delivery records; CRUD writes emit
`<Entity>Created/Updated/Deleted`; boot seeds subscriptions and starts the relay.
Verified end-to-end in [test/routes/eventRelay.test.ts](../../test/routes/eventRelay.test.ts).

### FRAME Phase 0 deduplication (hash-only) — NEW

Implements the Phase 0 item of [product-definition-frame-backend.md](../product/product-definition-frame-backend.md)
(§2.1, §6.1, §7). Scope is deliberately **hash-only** — no OWL/SHACL/RDF/SPARQL,
no NLP triple extraction (those are Phase 1+ and are absent, not stubbed).

- **Schema:** `claims` and `facts` gain `canonical_form`, `canonical_hash_value`,
  `deduplication_confidence`, `deduplicated_at` (all server-computed) + a partial
  unique index on `(problem_id, canonical_hash_value)`. New `deduplication_results`
  audit table + `dedup_match_type` enum (`no_match` | `exact_hash`).
- **Logic:** [src/domain/dedup.ts](../../src/domain/dedup.ts) — pure, deterministic
  `canonicalize` (NFKC → lowercase → whitespace-collapse → strip trailing `.!?`)
  and SHA-256 `semanticHash`. Zero model calls; fully unit-tested.
- **Gate:** the CRUD factory ([factory.ts](../../src/application/crud/factory.ts))
  computes the key on create, rejects an exact match within the same problem with
  `409 duplicate_resource` (new error class in [errors.ts](../../src/generated/errors.ts))
  naming the existing row, writes a `deduplication_results` row on every
  accept/reject, and re-canonicalizes on a `PATCH` that edits the statement.
- **Tests:** [test/unit/dedup.test.ts](../../test/unit/dedup.test.ts),
  [test/routes/dedup.roundtrip.test.ts](../../test/routes/dedup.roundtrip.test.ts),
  [test/routes/crud.lifecycle.test.ts](../../test/routes/crud.lifecycle.test.ts).

### FRAME Phase 2 reasoning engine — NEW

Phase 2 adds advisory reasoning surfaces without making automated output
authoritative:

- **Canonical-triple extraction:** `POST /problems/:id/reasoning/extract` writes
  `canonical_triple_candidates`. `CANONICAL_EXTRACTOR_URL` can point to an
  NLP/LLM extractor; otherwise `deterministic_pattern_v1` is used. Candidates
  stay pending until `POST /canonical-triple-candidates/:id/resolve`.
- **OWL-style inference:** `POST /problems/:id/reasoning/infer` reads
  `ontology_axioms` and curated equivalence tables, runs either an external
  `OWL_REASONER_URL` service or the local deterministic OWL fragment, and writes
  pending `reasoning_inferences`.
- **SQL propagation:** accepted triple candidates update `claims`/`facts`.
  Accepted equivalence inferences materialize into `entity_equivalences` /
  `property_equivalences`; accepted subsumption/domain/range inferences
  materialize into `ontology_axioms`. Rejected outputs remain auditable.

### Dead-code removal & coverage

The repo functions for problems/claims/facts create/get/update
(`insertProblem`/`getProblemById`/`insertClaim`/`getClaimById`/`updateClaim`/
`insertFact`/`getFactById`) were deleted — superseded by the CRUD layer and
unreferenced. The declarative Drizzle schema (`db/schema.ts`) is excluded from
coverage (its `index()`/`check()` callbacks run only at migration-generation
time; counting them as untested functions is meaningless). The 90/90/90 + 80%
gate passes (~97 / 83 / 99 / 97).

## Tests

- [test/crud/entities.zod.test.ts](../../test/crud/entities.zod.test.ts) — validation
  contracts: closed enums, confidence/supersession invariants, evidence anchor,
  no self-relationship, bibliographic ranges, partial updates.
- [test/crud/registration.test.ts](../../test/crud/registration.test.ts) — asserts all
  5 verbs × 46 entities are routed, RBAC-gated, and present in the OpenAPI document.

Run: `npm install && npm test` (264 passing) and `npm run test:coverage`
(90/90/90 + 80% branches gate passes).

## ADR-0004 convergence — trial artifacts & run parity (2026-08-13)

[ADR-0004](../adr/0004-trial-artifacts-run-parity.md) added the computational-run
parity surface: the `trial_artifacts` entity (converging `trail.ttl` §9.2's
first-class `trail:Artifact`, which frame_core had flattened to inline
`{type, description}` strings in `residue`), plural `execution.progressMetrics`
with optional confidence intervals, `formal_model_type` value `simulation`,
and `trials.parameters`. Receipt fields (`manifestRoot`, `bundleDigest`)
adopt RE-CRT 6.2's `EvidenceBundle` discipline; the `artifactIntegrityErrors`
domain law is the write-side analogue of its `EvidenceGateShape`.

Convergence gap surfaced while aligning: `frame-schema.ts` declares
`Agent.kind ∈ {human, ai, tool, system}` but frame_core's `agent_type` enum
had narrowed to `{human, ai_model}`. ADR-0004 adds `tool` and `system`
(additive); the `ai_model` → `ai` rename remains an open reconciliation item —
renaming an enum value rewrites rows and is not needed for parity.
