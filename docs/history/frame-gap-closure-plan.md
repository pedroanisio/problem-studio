---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-05"
---

# FRAME Unified-Fixture Gap-Closure Plan

> **Status: EXECUTED (2026-06-08; banner added 2026-08-13).** All 8 gaps are
> closed: the loader covers every persistent fixture section and the six new
> entities (directions, resumptions, attack plans, review patches, tooling
> updates, archived records) plus `statusCorrections` wiring are shipped and
> test-covered (`test/scripts/load-unified-fixture.test.ts` passes). The
> sections below are retained as the **record of what was built and why** —
> mirror of the convention in `frame-adoption-plan.md`.

Close every gap between the `frame-book-ramsey-4n-2_unified.json` fixture and the
persistence/API surface, so the whole document round-trips through the HTTP API
with nothing silently dropped.

## Scope

Re-inspection (current `main`/branch state, registry = 36 entities) classifies
the 27 fixture sections into three buckets. This plan addresses the **8 gaps**;
the 3 by-design envelopes are explicitly out of scope (closing them would
duplicate server-derived or file-assembly state — a defect, not a fix).

| Bucket | Sections | Action |
|---|---|---|
| **By-design non-persistent** (3) | `_confidence`, `_merge`, `_ingest` | **None.** Derived/provenance envelopes. Keep reported-as-skipped. |
| **Loader gap** (1) | `statusCorrections` | Wire into the loader. Entity already exists. |
| **Real API gaps** (7) | `directionFrontier`, `proposedDirectionFrontier`, `resumption`, `attackPlan`, `reviewPatch`, `toolingUpdate`, `supersededEntities` | New entities + tables + migrations + loader + tests. |

New entities introduced: **6** (the two direction sections collapse into one
`Direction` entity). Registry 36 → **42**.

## Design decisions (resolve before coding)

- **D1 — Merge the two direction sections into one `Direction` entity.**
  `directionFrontier` and `proposedDirectionFrontier` share a shape; the latter
  only adds `proposed: bool`. Model one `directions` resource with a `proposed`
  flag (default `false`). Avoids a near-duplicate table. (APPROVED)

- **D2 — `supersededEntities` → a generic `archived-records` tombstone table**,
  not per-entity supersession. The records are heterogeneous (any collection),
  already removed, and carry their full prior body. Columns:
  `fromCollection`, `originalId`, `reason`, `supersededAt`, `record (jsonb)`.
  (Contrast: proposed-trial supersession was modeled *in-place* because those
  rows stay live; archived records do not.) (APPROVED)

- **D3 — Status vocabularies: consult the FRAME vocabulary before choosing
  `enum` vs `text`.** Fixture shows `attackPlan.status="IN_PROGRESS"`,
  `reviewPatch/toolingUpdate.status="APPLIED"`. CLAUDE.md Rule 2 forbids
  inventing the closed set. **Action:** read `static/refs/human-readable/frame-vocabulary.md`
  (and existing pgEnums) for canonical status codes. If a closed set is defined,
  use a `pgEnum`; otherwise use `text` and record the open-set decision. Do not
  guess terminal values. (APPROVED)

- **D4 — Business keys vs server ids.** FRAME rows carry stable business keys
  (`directionId="D-reduction"`, ids like `claim:reduction`). The CRUD server
  reassigns the PK `id` to a UUID but preserves business-key fields. References
  to **business keys** (`proposedTrials.directionId`) need **no remap**;
  references to **`id`** (`problemId`, `claimId`, `addedByAgentId`) are remapped
  by the loader's existing id-map. `Direction.directionId` is therefore a
  **unique business key**, and is the join target — not the UUID PK. (APPROVED)

- **D5 — Every new entity MUST link to a problem (required FK).** Each new
  table carries a `problemId` **NOT NULL** FK → `problems` (`onDelete: cascade`);
  there are no problem-orphan rows. Source of the link, per section:
  - **Top-level present** — `resumption`, `reviewPatch`, `toolingUpdate` already
    carry `problemId`; remap it.
  - **Injected** — `directionFrontier`, `proposedDirectionFrontier`, `attackPlan`
    carry no `problemId` (single-problem fixture); the loader injects the loaded
    problem's server id. Do not infer tenancy any other way.
  - **Extracted** — `ArchivedRecord` takes `record.problemId` (verified present
    on all 3 superseded records) and remaps it.

  This is a hard precondition: if a section provides neither a top-level
  `problemId` nor an injectable single problem (e.g. a future multi-problem
  file, see R3), the loader must fail loudly rather than write an orphan.
  (APPROVED — problemId is a required link)

## The repeatable closure recipe (per entity)

This is the exact pattern already proven by the proposed-trial supersession
change (commit `9fe1bcb`). Each entity is an independent, shippable unit.

1. **`src/generated/db/schema.ts`** — add `pgEnum`(s) if D3 yields a closed set,
   then `pgTable` with `id/createdAt/updatedAt/version`, a **`problemId` NOT NULL
   FK → `problems`** (`onDelete: cascade`, per D5 — no problem-orphan rows), and a
   `*_problem_idx` index.
2. **`src/application/crud/entities.ts`** — import the table; append an
   `EntityDef` (`name`, `resource`, `...schemas({...}, refine?)`). Keep server-
   managed columns out of the create schema (strict()).
3. **Migration** — `npx drizzle-kit generate --name <entity>_table`; verify the
   SQL is *only* the intended DDL (no drift), commit the `.sql` + `*_snapshot.json`
   + `_journal.json`.
4. **`test/crud/entities.zod.test.ts`** — bump the registry-count assertion
   (`toHaveLength`) and add accept + reject (strict/cross-field) cases.
5. **`test/routes/<entity>.test.ts`** — POST → 201 → GET round-trip via the
   `getRouteHarness` (pg-mem builds the table from Drizzle metadata
   automatically — no harness change).
6. **`scripts/load_unified_fixture.py`** — add a `LOAD_PLAN` entry in FK order;
   inject `problemId` where the section lacks it (D5). The generic id-remap and
   OpenAPI field-projection need no change.
7. **Gates** — `npx vitest run` (full), `npm run build`, `npm run check:docs`
   all green before the next entity.

## Entity specifications

Field types are Drizzle column → Zod create-field. `*` = required.

### 1. `Direction` → `/directions`  (closes `directionFrontier` + `proposedDirectionFrontier`)
| Column | Type | Notes |
|---|---|---|
| problemId* | text FK→problems | injected by loader (D5) |
| directionId* | text, **unique (problemId, directionId)** | FRAME business key (D4) |
| status* | `frontierStatus` enum | reuses existing enum (`FR:UNT/VIA/PRM/DED/BLK/RTY`) — verified covers fixture |
| label* | text | |
| basis | text[] default `{}` | |
| proposed | boolean default false | `true` for the proposedDirectionFrontier rows |

Loader: load **before** `proposedTrials`/`statusCorrections` is *not* required
(D4 — `directionId` is a business key, not remapped), but load it early for
readability. Two fixture sections → one resource; set `proposed=true` for the
`proposedDirectionFrontier` bucket (mirror the supersededProposedTrials marker
pattern).

### 2. `Resumption` → `/resumptions`  (closes `resumption`)
| Column | Type |
|---|---|
| problemId* | text FK→problems |
| dead | text[] default `{}` |
| promising | text[] default `{}` |
| untried | text[] default `{}` |
| nextAction | text |
| doNotRepeat | text[] default `{}` |
| promisingAdditions | text[] default `{}` |
| doNotRepeatAdditions | text[] default `{}` |

Fixes the **dangling contract**: `frameSessions.resumptionId` ([schema.ts])
finally has a referent. See Phase 4 for upgrading it to a real FK.

### 3. `AttackPlan` → `/attack-plans`  (closes `attackPlan`)
| Column | Type | Notes |
|---|---|---|
| problemId* | text FK→problems | injected (D5) |
| status* | enum or text | **D3** |
| goal* | text | |
| basis | jsonb | object in fixture |
| plannedGates | jsonb | array<object> |
| doNotRepeat | text[] default `{}` | |
| executed | text[] default `{}` | |

### 4. `ReviewPatch` → `/review-patches`  (closes `reviewPatch`)
| Column | Type | Notes |
|---|---|---|
| problemId* | text FK→problems | |
| status* | enum or text | **D3** (`APPLIED`) |
| keepProblemVerdict | `problemVerdict` enum | reuses existing enum |
| note | text | |
| appliedAt | timestamptz | |

### 5. `ToolingUpdate` → `/tooling-updates`  (closes `toolingUpdate`)
| Column | Type | Notes |
|---|---|---|
| problemId* | text FK→problems | |
| status* | enum or text | **D3** |
| keepProblemVerdict | `problemVerdict` enum | |
| appliedAt | timestamptz | |
| addedByAgentId | text FK→agents (set null) | remapped |
| artifact | text | a work business-key/id (no FK — may be external) |
| note | text | |
| producedEvidence | text[] default `{}` | |

Loader order: **after** `agents` and `works` (id-remap for `addedByAgentId`).

### 6. `ArchivedRecord` → `/archived-records`  (closes `supersededEntities`, D2)
| Column | Type | Notes |
|---|---|---|
| problemId* | text **NOT NULL** FK→problems | from `record.problemId` (present on all 3 superseded records — verified), remapped (D5) |
| fromCollection* | text | e.g. `"facts"` |
| originalId* | text | `record.id` business key |
| reason* | text | |
| supersededAt | timestamptz | |
| record* | jsonb | the full prior body, verbatim |

## Sequencing (phased, each independently shippable)

| Phase | Work | New entities | Complexity | Value |
|---|---|---|---|---|
| **0** | Wire `statusCorrections` into `LOAD_PLAN` (no schema) | 0 | XS | Closes the 1 loader gap immediately |
| **1** | `Direction` | +1 | M | Kills `proposedTrials.directionId` dangling refs; merges 2 sections |
| **2** | `Resumption`, `AttackPlan`, `ReviewPatch`, `ToolingUpdate` | +4 | M | Closes the process/audit layer; fixes `resumptionId` referent |
| **3** | `ArchivedRecord` | +1 | M | Closes the tombstone gap |
| **4** *(optional)* | Upgrade `frameSessions.resumptionId` → real FK→`resumptions` (nullable, `onDelete: set null`) | 0 | S | Hardens the contract; separate migration |

Registry assertion walk: 36 → 36 (P0) → 37 (P1) → 41 (P2) → 42 (P3).

After all phases, the loader's "NO CRUD endpoint" report should list **exactly**
`_confidence`, `_merge`, `_ingest` — and nothing else.

## Testing & acceptance

- **Per entity (TDD, Red→Green):** zod accept/reject + route round-trip (above).
- **Loader integration:** extend the dry-run assertion so the skipped report
  equals the 3 envelopes only. Add one end-to-end loader test (pg-mem-backed or
  documented manual run) asserting non-zero `importedCount` for each new section.
- **Coverage gate:** new branches (cross-field refines) must clear the 90/90/90
  + 80-branch thresholds (see [[coverage-gate-decisions]]); dead PALS branches
  excluded as already established.
- **Global gates:** `vitest run` (full), `tsc`, `check:docs` green each phase.

## Risks & constraints

- **R1 — Historical path name, operator-owned file.** All six tables land in
  `src/generated/db/schema.ts`, which is the canonical operator-maintained
  `frame_core` schema despite the historical `generated` directory name. Do not
  treat this as a tooling boundary or assume automation may replace FRAME
  tables. **Mitigation:** keep ownership wording aligned with README and
  `docs/history/frame-core-reconciliation.md`; if automated schema tooling is
  reintroduced, it must consume the canonical schema or produce reviewed patches
  rather than replace it.
- **R2 — Status vocabularies (D3).** Do **not** ship invented enum sets. Block
  P2 on reading the FRAME vocabulary; fall back to `text` if undefined.
- **R3 — Single-problem assumption (D5).** `problemId` injection is correct only
  for single-problem fixtures. If multi-problem unified files appear, the loader
  must key injection per-problem. Document the precondition in the loader.
- **R4 — Idempotency.** Re-running the loader creates duplicates for non-deduped
  entities (new UUIDs). None of the new tables define a dedup gate; note that a
  unique business-key index (e.g. `(problemId, directionId)`) is the backstop —
  add it where a natural key exists (Direction has one; the audit singletons do
  not).

## Out of scope (and why)

- `_confidence` — server recomputes it from clauses; persisting duplicates truth.
- `_merge` — describes how the JSON file was assembled, not domain state.
- `_ingest` — external-source provenance; its payload already materializes as
  `facts`/`works`.

Closing these would re-introduce the exact redundancy PALS's Law warns against.
