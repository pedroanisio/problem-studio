---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5 via Claude Code"
  date: "2026-08-13"
---

# Changelog

All notable changes to problem-studio are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions
follow the repository's semantic-versioning convention. Dates are UTC.

## [3.0.1] — 2026-08-13

Polish pass (4-angle review: reuse, simplification, efficiency, altitude). No
API surface change; one schema change.

### Changed

- **Shared route plumbing** (`src/application/route-helpers.ts`): `rolesInclude`
  / `registerPolicies` / the auth preamble existed in seven copies across the
  hand-written route files; all now import one module.
- **Locator single source of truth** (`src/domain/source-locator.ts`): the zod
  schema is the only definition; the resolver derives its type from it and the
  resolve route re-parses persisted JSONB before trusting it (422 on invalid).
- **Resolve route holds no transaction across the external fetch**: read (txn)
  → doc-ray/scrapper fetch (no txn) → atomic writes (txn); the pool is no
  longer pinned for up to 10 s per resolve. The 200 response is now a named
  OpenAPI component (`ResolveQuotationResult`) for typed SDK generation.
- **`GET /frame/vocabulary` is built once** at registration and served
  pre-serialized (it rebuilt ~50 KB of JSON per request on a public endpoint);
  the outbox event catalog is memoized.
- **Migration 0032** drops `trial_artifacts_trial_idx` — a strict prefix of the
  `(trial_id, kind)` composite; it only doubled index write amplification.
- Doc-drift guard reads each doc once; shared `outboxEvents` test helper; PII
  allowlist now checked for stale entries in both directions.

## [3.0.0] — 2026-08-13

Computational-run parity ([ADR-0004](./docs/adr/0004-trial-artifacts-run-parity.md)):
frame_core gains the slots a computational trial (e.g. a MOSAIC discrete-event
run) needs to round-trip losslessly.

**Major bump.** `Trial.execution.progressMetric` (singular object) is replaced
by `progressMetrics` (array; optional `unit` and confidence `interval`). No
compatibility alias; migration 0030 rewrites stored rows. Writers of the old
shape are rejected with the usual `ER:*` envelope.

### Added

- **`trial_artifacts` entity** (`/trial-artifacts`, 44th CRUD resource) —
  first-class artifact rows on a trial: `kind` (`AR:*`), inline `content`
  **or** external `bundlePath`, plus the RE-CRT 6.2 receipt fields
  `manifestRoot` / `bundleDigest` and `verified`, gated by the
  `artifactIntegrityErrors` domain law (verified ⇒ integrity anchor). Full
  RLS + tenant-stamp contract ships in migration 0030.
- **`formal_model_type` value `simulation`** — executable models stop
  masquerading as `other`.
- **`agent_type` values `tool` and `system`** — closes the convergence gap
  with `frame-schema.ts` `Agent.kind` (see `frame-core-reconciliation.md`).
- **`trials.parameters`** (jsonb) — the design point a trial executed; with
  `parent`, sweeps map as parent invocation + child per point.
- **Resolvable evidence** ([ADR-0005](./docs/adr/0005-resolvable-evidence.md)):
  `Quotation.sourceLocator` — a structured pointer into **doc-ray** (documentId
  + sentence ordinals + optional char offsets) or **scrapper** (captureId) —
  and `POST /quotations/{id}/resolve`, which fetches the cited span through the
  `DOC_RAY_URL` / `SCRAPPER_URL` hooks, checks whitespace-insensitive
  containment of the quotation body, stamps the quotation
  (`resolvedAt`/`resolvedMatch`/`resolvedDigest`, server-set), mints a **GT-4
  GateRecord** (`TL:STO`, `producesEvidence: E:REF`) with the query and the
  honest match/mismatch result, and emits `QuotationResolved`. An unreachable
  or unconfigured source is a 502 and records nothing (no gate record without
  a tool call). Quote fidelity ≠ claim truth: claim verification remains a
  separate act that may cite the gate record. Migration
  `drizzle/0031_gray_falcon.sql` (nullable columns, no backfill).

### Migration guidance (2.x → 3.0.0)

- Run `npm run db:migrate` for migrations 0030 (rewrites `progressMetric` →
  `progressMetrics`) and 0031 (adds `quotations.source_locator` + resolution
  stamps; nullable, no backfill).
- Writers of `Trial.execution.progressMetric` (singular) must switch to the
  `progressMetrics` array.
- To use quotation resolution, set `DOC_RAY_URL` and/or `SCRAPPER_URL`; leaving
  them unset keeps the endpoint failing closed with `external_service_failed`.

## [2.0.0] — 2026-08-13

Closes the five findings of [SURFACE_GAP_AUDIT.md](./SURFACE_GAP_AUDIT.md)
(behavioral mapping to the FRAME ontology reconstruction).

**Major bump.** The write path now rejects requests v1.0.0 accepted: claim
demotions outside the transition matrix (ADR-0003), `VRF` without a passing
verification record, and `V:SOL` without a GT-3 gate record. Consumers must
follow the migration guidance below.

### Added

- **Watch-loop automation** (audit §4.1): `POST /observations` now fires the
  named watch condition atomically with the insert — the watch flips to
  `triggered` (recording `evidenceTypeWhenTriggered`), `unblocks-direction` /
  `advances-frontier` / `excludes-direction` deltas update the affected
  `directions` row, `confirms-fact` / `refutes-fact` update the `facts` row,
  and `solves-problem` is checked against the problem-verdict law (rejections
  are recorded, never silently applied). The 201 response carries a `firing`
  summary (`triggered`, `watchStatus`, `applied[]`, `rejected[]`), documented
  in the OpenAPI description of the operation. A dismissed watch records the
  observation without firing.
- **`gate_records.trial_id`** (audit §4.2): the ontology's
  `Trial → hasGateRecord` edge, as a nullable FK (`ON DELETE SET NULL`) with
  an index; `trialId` is STRICT-validated when present. Migration
  `drizzle/0029_clear_komodo.sql`.
- **Explicit claim transition relation** (audit §4.5, ADR-0003):
  `CLAIM_QUALITY_TRANSITIONS` + `claimTransitionErrors` in
  `src/domain/frame-core.ts`, enforced on every claim state change and served
  live at `GET /frame/vocabulary` (`transitions.claim_quality_status`).
- **Domain-semantic outbox events** (audit §4.4): `ClaimTransitioned`
  (lifecycle transition with provenance), `WatchTriggered` (firing outcome
  with applied/rejected deltas), `ProblemVerdictChanged` (verdict moves from
  clause recompute, direct PATCH, or watch effects). CRUD-grain
  `<Entity>Created/Updated/Deleted` events are unchanged; `GateRecordCreated`
  remains the gate event (a gate record's pass/fail is not mechanically
  judgeable, so no separate `GatePassed` event is fabricated).
- **Session-boundary law wiring**: closing a `FrameSession` (setting
  `verdict` or `terminationReason`, on PATCH or an already-closed create)
  is rejected (422) while any claim of the problem is in the transient
  `VRF×CTD` state (`assertStableAtSessionBoundary`, previously unwired).

### Changed

- **`VRF` requires a passing verification record** (audit §4.3): in addition
  to the evidence-grade law (C2), a claim can reach `VRF` only when ≥1
  `verifications` row with `result=true` exists for it
  (`assertClaimVerificationConsistency`). `Evidence → Verification → VRF`,
  never `Evidence → Fact`.
- **`V:SOL` requires a GT-3 gate record** (audit §4.2, frame-method §3.1):
  the clause-driven recompute derives `V:RUV` (naming the missing gate in
  `verdictBasis`) when all verdict-critical clauses are satisfied but no
  `GT-3` `GateRecord` exists; direct `PATCH` to `V:SOL` and watch
  `solves-problem` effects are rejected under the same law.
- **Claim transitions are constrained** (ADR-0003): on the active phase,
  `VRF` may only move to `VRF`/`RFT`; `RFT` never changes status again
  (corrections are new claims). All other statuses remain open.
- **Fixture loader** (`scripts/load_unified_fixture.py`): before each
  deferred `VRF` upgrade, the loader now POSTs a passing verification record
  attributing the verification to the source artifact's session (explicit,
  auditable import provenance).
- `deriveProblemVerdictFromClauses(clauses, currentVerdict?, gt3Present?)`
  gained the third parameter (defaults to `false` — fails closed);
  `problemVerdictErrors` accepts `gt3Present` for the `V:SOL` gate.

### Migration guidance

- Run `npm run db:migrate` (or `make db-migrate`) to apply
  `drizzle/0029_clear_komodo.sql` (adds `gate_records.trial_id`, its FK and
  index). The column is nullable — no backfill required.
- Data flows that PATCH claims to `VRF` must create a passing
  `POST /verifications` record first (see the updated loader for the
  pattern).
- Flows that expect `V:SOL` from clause satisfaction must record a `GT-3`
  gate (`POST /gate-records` with `gate: "GT-3"`) before the final clause
  update or verdict PATCH.
- Consumers that demoted `VRF` claims in place must switch to supersession
  (new claim + `lifecycleStatus: "superseded"`) or refutation with `E:CTR`.

### Verification

Full vitest suite (880 tests: 874 passed, 6 skipped), coverage thresholds
(statements 98.18 / branches 90.01 / functions 98.58 / lines 98.18 against
the 90/90/90/90 floor), Postgres
RLS suite against the migrated schema, and every `make check` guard
(doc-drift, NLP architecture, db-generate idempotency, OWL/EPCL/TRAIL/BCP
alignment) pass at this change.

## [1.0.0] — baseline

Everything before 2026-08-13, reconstructed from the conventional-commit
history rather than release notes (this changelog was introduced with 2.0.0;
run `make changelog-draft` or `git log --oneline` for the full trail).
Highlights: the FRAME domain adoption (DM-1…DM-7 — entities, clause-driven
verdicts, derived frontier, monitor vocabulary), the unified-fixture
gap-closure entities and loader, the Phase 2 reasoning layer (canonical
extractor / OWL reasoner integrations behind URL hooks), multi-tenant
control plane with Postgres RLS, PII encryption + registry, the transactional
outbox + webhook worker, the FRAME/EPCL/TRAIL/BCP ontology exports with CI
alignment guards, and the doc-drift guard introduced by the 2026-07-23
doc-hygiene audit.
