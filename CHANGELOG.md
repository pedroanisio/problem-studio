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

## [5.0.2] — 2026-08-14

### Fixed

- **Server-managed read fields are now DECLARED in the read schemas** —
  `Claim.dirty`/`dirtiedAt`/`quarantined`, `Evidence.voidedAt`,
  `ClaimRelationship.conflictResolution`/`conflictResolvedAt` (optional,
  never writable). The read schemas carry `additionalProperties: false`, so
  omitting them made the published contract deny fields the server actually
  returns — and schema-faithful consumers (the generated SDK) stripped them:
  a typed client could never observe quarantine. Caught by the typed-SDK
  live smoke of the 5.0.1 train. Generic fix: `EntityDef.serverReadFields`.

## [5.0.1] — 2026-08-14

### Fixed

- **`Claim` READ schema no longer requires `falsifier`** (`ClaimCreate` still
  does). ADR-0014's migration rule keeps NULL falsifiers on pre-5.0.0 rows and
  the serializer drops nulls, so a GET response may legitimately omit the
  field — the 5.0.0 read schema made the server violate its own published
  contract on every legacy row. Generic fix: `EntityDef.readOptional` excludes
  admission-required-but-legacy-nullable fields from the read `required` list.

## [5.0.0] — 2026-08-14

### Added

- **ADR-0014: contradiction, merge, and the flips (FRAME-VISION v2 parity,
  Batch 4 of 4 — the program completes)**:
  - **Contradiction is an event**: a `contradicts` relationship quarantines
    BOTH claims (`quarantined`, system-set; quarantine outranks session
    acceptance in the use-gate; joins the review queue) and fires
    `ClaimConflictRaised`. Resolution via
    `POST /claim-relationships/{id}/resolve-conflict`
    (`scope-repair | supersession | refutation` — refutation last) is
    recorded on the edge (re-resolution refused; recurrence = new edge);
    quarantine lifts per claim only with no other open conflict;
    `ClaimConflictResolved` fires. The sweep and merge report
    `potentialConflicts` (same subject+predicate, differing objects).
  - **Merging maps**: `POST /problems/{id}/merge {fromProblemId}` — union by
    canonical content hash; new claims copy with provenance and arrive dirty
    + unreviewed (merge grants provenance, not acceptance); duplicates
    deduplicate; conflict checks run at merge; the source is preserved.
    `ProblemsMerged` event; `MergeResult` component.

### Changed

- **BREAKING: `falsifier` is required at claim admission** — the ADR-0011
  grace period ends as scheduled. Migration: loaders supply a MARKED
  placeholder for pre-5.0.0 fixtures; existing rows keep NULL and surface in
  the sweep's `falsifiers.missing` lint. The anti-restatement gate now
  applies containment only to statements ≥ 12 normalized characters.
- **`minStrength` gates verification**: a claim declaring its evidence bar
  cannot reach VRF/DRV on weaker valid support (422).
- Migration `0041` (quarantined, minStrength; conflictResolution/-At on
  claim-relationships).

## [4.7.0] — 2026-08-14

### Added

- **ADR-0013: attention & scale (FRAME-VISION v2 parity, Batch 3 of 4)** —
  review becomes bounded and real:
  - **`Claim.critical`** (authored) and **`Claim.dirty`/`dirtiedAt`**
    (system-set): evidence writes, justification-set writes, and claim
    PATCHes mark the claim and its dependents (through sets ∪ depends_on)
    dirty; the sweep's revalidation clears the flags.
  - **Bounded review**: the slate gains `reviewQueue = critical ∪ dirty`.
  - **Use forces disposition**: a justification-set write declaring its
    acting `frameSessionId` (transient, stripped before storage) is refused
    unless every member is `accepted` in that session — contested members
    are quarantined; the 422 names the members. Session-less writes stay
    ungated (the rule is session-relative).
  - **Budgeted resumable sweeps**: `sweep({budget})` bounds external
    rechecks (oldest-first); report gains `coverage: full|partial` +
    `frontier.quotationsRemaining`. Structural derivation always runs
    complete; partial is never reported as full. Resumption is natural —
    re-stamped quotations sort last, dirty flags persist.
  - Migration `0040`.

## [4.6.0] — 2026-08-14

### Added

- **ADR-0012: justification sets (FRAME-VISION v2 parity, Batch 2 of 4)** —
  justification becomes disjunctive:
  - New CRUD resource **`justification-sets`** (`claimId`, `members[]` STRICT):
    AND within a set, OR across a claim's sets. Explicit sets override the
    claim's implicit `depends_on` conjunctive set — pre-existing ledgers
    derive unchanged, no data migration.
  - **Set-aware sweep planner**: a claim demotes only when EVERY set fails;
    causes trace to the invalid roots. The opt-in weakest-link cap now
    evaluates PER SET (one strong route carries a VRF claim).
  - **Acyclicity through sets ∪ depends_on** enforced at write time
    (self-membership and joint cycles are 422).
  - **Strength propagation**: `strengthNow` on slate rows — min through a
    set (including the claim's own valid evidence), max across sets;
    witnessed > checked > measured > cited.
  - Migrations `0038` (table) + `0039` (RLS contract).

## [4.5.0] — 2026-08-14

### Added

- **ADR-0011: evidence discipline (FRAME-VISION v2 parity, Batch 1 of 4)** —
  the vision document's v2 revision is committed with this release as the
  requirements source:
  - **Claim falsifiers**: optional `falsifier` field with a syntactic
    admission gate (a falsifier that restates the claim is a 422); the sweep
    lints coverage (`falsifiers.missing`/`.vacuous`). The hard requirement
    flips in Batch 4.
  - **Evidence strength tiers** `witnessed|checked|measured|cited`, defaulted
    from evidence type at write (E:HEU/E:NIL carry none; nothing defaults to
    `measured`); `measured` requires an `environment` binding (422 otherwise).
  - **Evidence lifecycle** `valid → voided` (one-way): voiding requires a
    `voidNote`, stamps `voidedAt` server-side; the sweep demotes claims whose
    every supporting evidence row is voided — to OPN, never RFT.
  - **Negative-result certificates**: `certificateRef` +
    `certificateManifestRoot` (64-hex); the sweep lists valid uncertified
    negatives for backfill.
  - **Reading receipts**: `Citation.readAt`; the sweep counts
    `unreadCitations` — an unopened reference is a pointer, not evidence.
  - Migration `0037`; sweep report gains three lint fields.

## [4.4.0] — 2026-08-14

### Added

- **ADR-0010: vision-fidelity residuals** — closes every deferral recorded in
  ADRs 0007–0009:
  - **Claim validity context**: optional `assumptions` (string array),
    `validFrom`, `validUntil` on claims (FRAME-VISION "claims preserve their
    context"); absent-when-unset.
  - **Verifier pinning**: optional `verifierRef` and `verifierManifestRoot`
    (64 lowercase hex, 422 otherwise) on verifications — the ADR-0004 receipt
    discipline applied to the verifier itself.
  - **Opt-in weakest-link cap**: `POST /problems/{id}/sweep` accepts
    `weakestLink: true` — VRF requires all `depends_on` deps VRF, DRV requires
    VRF/DRV, evaluated to a fixpoint; default off (retroactive enforcement is
    deliberate, never implicit). Same GT-3-gated demotion path as ADR-0009.
  - **Stale-defeat flagging**: the sweep report gains `staleDefeats`
    (ADR-0008 §2.5) — reported, never mutated.
  - **Brief contestation block**: the researcher brief lists contested claims
    (statement, session count, rationales) so contestation is never invisible
    to the next reader.
  - Migration `0036` (five nullable columns, no backfill).

## [4.3.0] — 2026-08-14

### Added

- **ADR-0009: the enumeration sweep (ADR-0007 Phase 3 — the one-flow roadmap
  completes)** — `POST /problems/{id}/sweep` (FRAME-VISION Enumeration /
  `proved_now`):
  - re-verifies every previously resolved quotation against its live source
    (ADR-0005 law: mismatches recorded honestly, unreachable sources reported
    and record nothing; `rechecked = matched + mismatched + unreachable`);
  - traverses the `depends_on` DAG (`planSweepDemotions`,
    [src/domain/sweep.ts](./src/domain/sweep.ts)) and demotes every `VRF`/`DRV`
    claim whose justification reaches a refuted or superseded claim to `OPN`
    — a SYSTEM DERIVATION with a GT-3 gate record per demotion and
    `ClaimDemoted` events; the ADR-0003 authored matrix still refuses client
    `VRF→OPN` (regression-pinned);
  - with `frameSessionId`, records every demotion as a `contested`
    session-assessment (clean-slate loop closes: the sweep reopens, it does
    not bury);
  - `SweepCompleted` event per run; named `SweepResult` component; idempotent
    on a healthy ledger. No schema migration.

## [4.2.0] — 2026-08-13

### Added

- **ADR-0008: grounded obstruction triage (ADR-0007 Phase 2)** — RE-CRT's
  obstruction calculus becomes operational FRAME structure:
  - `obstructionSeverity` gains **`Bypass`** (validated, β = 0) and
    **`OpenBypass`** (unvalidated); severity now IS the RE-CRT type axis.
  - New optional **`blockingStrength`** (β) with the write-enforced type↔β
    invariant (Blocking → 1, Partial → (0,1), Bypass → 0), and
    **`defeats: string[]`** — bipartite defeat edges (only (Open)Bypass rows
    attack, only Blocking/Partial rows are attacked; STRICT references; a
    PATCH cannot smuggle a violation). Bipartite typing makes defeat cycles
    structurally impossible (RE-CRT v6.1).
  - **`deriveFrontier` computes the grounded labelling**: a barrier defeated
    by a validated bypass stops blocking; a target every barrier of which is
    defeated derives **`FR:RTY`** (reinstated ≅ `BlockedButBypassed`) with
    barriers AND defeaters in its basis; any undefeated barrier governs
    (universal, barrier-tethered reinstatement — the RE-CRT 6.0 correction).
    `OpenBypass` defeats are recorded but inert until promotion. Old-shape
    rows derive exactly as before (regression-pinned).
  - Alignment bridge updated from gap-declaration to adoption
    (`FR:RTY ≅ recrt:BlockedButBypassed`, `defeats ≅ bypassDefeatsBarrier`,
    `blockingStrength ≅ recrt:blockingStrength`; 21 links).
  - Migration `0035` (enum values + two nullable/defaulted columns; no
    backfill).

## [4.1.0] — 2026-08-13

### Added

- **ADR-0007: FRAME × RE-CRT one flow** ([docs/adr/0007-frame-recrt-one-flow.md](./docs/adr/0007-frame-recrt-one-flow.md)) —
  FRAME is the single method; RE-CRT is its structural layer. The FRAME-VISION
  requirement map names an enforcing mechanism for every precept (Evidence /
  Division / Order / Enumeration + clean slate), with Phases 2 (grounded
  obstruction triage) and 3 (enumeration sweep) declared.
- **`frame-recrt-align.ttl`** — the fifth generated ontology artifact
  ([scripts/generate-frame-recrt-align.ts](./scripts/generate-frame-recrt-align.ts)):
  machine-traceable RE-CRT ↔ FRAME bridge, drift-proof on both sides (FRAME
  codes from frame-core; every `recrt:` term existence-checked against
  re-crt.ttl). Wired into `make check-frame`/`gen-frame` and CI; guarded by
  `test/unit/frame-recrt-align.test.ts`.
- **Clean-slate sessions (ADR-0007 Phase 1, FRAME-VISION)** — new CRUD resource
  **`session-assessments`** (`frameSessionId`, `claimId`, `disposition:
  unreviewed|accepted|contested`, `rationale?`; one per (session, claim)) and
  read-model **`GET /frame-sessions/{id}/slate`**: the problem's claims with
  live epistemic state joined with THIS session's dispositions, defaulting
  `unreviewed`. Dispositions are structurally orthogonal to epistemic state —
  only evidence moves a claim. Migrations `0033`/`0034` (table + full RLS
  contract: tenant policy, forced RLS, parent-scoped tenant-stamp trigger).
- `EntityDef.uniqueBy` — generic composite-natural-key refusal in the CRUD
  factory (409 with the existing id), backing DB unique indexes so the pg-mem
  harness enforces the same contract as production postgres.

## [4.0.0] — 2026-08-13

### Added

- **Environment + wiring soundness guard** — `make doctor` / `npm run check:env`
  ([scripts/check-environment.mjs](./scripts/check-environment.mjs)). Asserts the
  preconditions `make verify` silently assumed: Node major agreement across
  `engines`/`Dockerfile`/CI, lockfile↔`package.json` sync and installation, the
  bidirectional `.env.example` contract (every var read is declared, every var
  declared is read), secret hygiene, `make help`/`.PHONY` completeness, the
  CLAUDE.md DISCLAIMER mandate, and — derived from `make -n verify` rather than
  hand-mirrored — that `make verify` still runs exactly the gates `ci.yml` runs.
  Wired into `make check`, `make verify`, and CI.
- `make lint` target and `engines.node` (`>=22`) in `package.json`.
- **`problem_id` filter on the uniform CRUD list surface** — `GET /<resource>?problem_id=X`
  now narrows the page to that problem, on every `frame_core` resource whose table
  carries the column. Declared in the served OpenAPI for exactly those resources
  ([src/application/crud/register.ts](./src/application/crud/register.ts)) and
  ANDed with the tenant predicate, so a filter can never widen scope.

### Fixed

- **List routes accepted `problem_id` and silently ignored it.** `GET /obstructions?problem_id=X`
  returned every row in the tenant — for a real id, another problem's id, and a
  garbage uuid alike — because the handler read only `limit`/`offset` and dropped
  the rest of the query. A problem-scoped read therefore answered with tenant-wide
  rows; a reader of the Hadamard-668 record concluded from it that another
  problem's records were misfiled under theirs. Reported from frame-research-lab,
  2026-08-13. Regression suite:
  [test/routes/crud-list-query-contract.test.ts](./test/routes/crud-list-query-contract.test.ts).

### Changed

- **BREAKING (list query): undeclared and out-of-range query parameters are now
  rejected with `422 ER:VAL` instead of being dropped or clamped.** The list query
  is parsed by a strict per-entity Zod schema
  ([src/application/crud/factory.ts](./src/application/crud/factory.ts) —
  `listQuerySchema`): `limit` must satisfy the documented `1..200` (previously
  clamped, so `limit=999` silently returned 200 rows and `limit=abc` silently
  returned 50), `offset` must be `>= 0` (previously clamped), and any other
  parameter — including a camelCase `problemId`, or `problem_id` on a resource
  with no such column — is refused rather than accepted and discarded. Input the
  server cannot honour must fail loudly; the previous behaviour let a caller
  believe a filter or page size had been applied when it had not.
  Makefile's "mirrors ci.yml step for step" contract. The new `verify-mirrors-ci`
  assertion makes the contract executable, so it cannot drift again silently.
- `package-lock.json` still declared version `3.0.1` after the 3.1.0 and 3.1.1
  bumps; regenerated (metadata only, no dependency tree change).

## [3.1.1] — 2026-08-13

### Fixed

- **One undecryptable PII field no longer takes down a collection read**:
  `GET /agents` returned 500 `ER:INT` ("Unsupported state or unable to
  authenticate data") for every caller because a single seeded row's
  `notes` envelope was encrypted under a key the server no longer holds,
  and the AES-GCM auth failure escaped `decryptEntityPiiForResponse`
  straight through the CRUD list path. An undecryptable PII field is now
  redacted **by omission** (absent — the contract's shape for an
  unavailable value, schema-safe for string and jsonb columns alike) with
  one structured `pii.decrypt_failed` warning naming entity, field, and
  row id so the operator can repair or re-key the row. Healthy fields and
  rows are untouched; PII writes still fail loudly on a missing key.
  Pinned by `test/unit/pii-decrypt-failure.test.ts` and
  `test/routes/agents-list-undecryptable.test.ts` (key-rotation replay of
  the incident). Surfaced by the frame-front v0.3.0 UAT gate.

## [3.1.0] — 2026-08-13

Best-practices remediation ([BEST_PRACTICES_ALIGNMENT.md](./BEST_PRACTICES_ALIGNMENT.md)
findings M1–M3, D1–D2), executed test-first with regression guards for each fix.

### Added

- **`GET /errors/{error_class}`** — the ADR-0001 error registry served as
  public reference data (code, status, retryability, default remediation,
  governing law). Every problem envelope's `type` now dereferences here.
- **API evolution policy** ([ADR-0006](./docs/adr/0006-api-evolution-policy.md)):
  versioned hard cutover for pinned consumers, made machine-visible as
  `info.x-evolution-policy` in the served spec. Guarded by
  `test/architecture/evolution-policy.test.ts`, which also pins spec
  version == package version (that drift shipped in 3.0.1: spec stayed
  at 3.0.0).
- **Route↔spec parity guard** (`test/openapi-parity.test.ts`): every
  registered route must appear in the served OpenAPI document and vice
  versa (~270 operations, both directions, with an explicit infra
  allowlist).
- **Lint gate** (`biome.json`, `npm run lint`, CI step): correctness-focused
  Biome rules over `src`/`test`/`scripts`, error-level blocking, formatter
  off (no mass reformat). Wiring guarded by
  `test/architecture/lint-gate.test.ts`. Pre-existing error-level findings
  (assignment-in-expression ×3, iterable-callback-return ×1) fixed.

### Changed

- **Problem envelope `type` is now resolvable**: registry classes emit the
  path-absolute reference `/errors/<class>` (resolves against the request
  origin per RFC 3986 §4.2) instead of the reserved documentation domain
  `https://errors.example/…`; non-registry framework titles emit
  `about:blank` per RFC 9457. Consumers matching on the machine-stable
  `code`/`title` fields (the ADR-0001 contract) are unaffected; consumers
  matching full `type` URLs must update the prefix. Guarded by
  `test/errors.type-resolvable.test.ts`.
- **Command handlers share one pipeline**
  (`src/generated/middleware/commandPipeline.ts`): the auth → rate-limit →
  tenant → idempotency → CR29 merge → validate → RBAC → G11 response-guard
  sequence existed in five pasted copies (which is why CR9/CR29 fixes had
  to be re-applied per handler); all five command handlers now run through
  the single representation. Behavior pinned by
  `test/unit/command-pipeline.test.ts` (12 cases, incl. CR9 ordering and
  strict path/body id match).

The same version also fixes the two defects surfaced by live MCP
verification against real data (both were invisible to mock-based tests;
new contract suites pin them). These landed as a parallel session's work;
the duplicate `[3.1.0]` heading the merge produced was folded into this
single section.

### Fixed

- **Responses conform to the published contract on sparse rows** (F1): unset
  optional columns were serialized as explicit `null`, but the OpenAPI types
  them as absent-when-unset — spec-validating consumers (the SDK's PALS
  boundary) failed closed on every real row. `serializeRow` (CRUD factory and
  reasoning routes) now omits NULL columns. Consumers see absent fields, as
  the contract always promised. Pinned by
  `test/routes/sparse-serialization.test.ts`.

### Changed

- **Tenant API keys reach the full tenant realm** (F2): every hand-written
  tenant-facing route — dossier, frontier, brief, metrics, generativeness,
  paper, validate, export, RDF query/sync/SHACL, imports, dedup/reasoning
  reviews, nested problem lists, and `POST /quotations/{id}/resolve` — now
  accepts `APPLICATION_AUTH_SCHEMES` (bearer JWT + `x-api-key`), matching the
  CRUD surface that already exposed the same data. The admin control plane
  stays bearer-only. Pinned by `test/routes/tenant-api-key-surface.test.ts`.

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
