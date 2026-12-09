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

Each entry names the decision behind it. The reasoning lives in the ADR it cites,
indexed at [docs/README.md](./docs/README.md); the standards those decisions answer
to are [PURPOSE.md](./PURPOSE.md) and [FRAME-VISION.md](./FRAME-VISION.md), and the
process that produced them is [CLAUDE.md](./CLAUDE.md). Start at
[README.md](./README.md) for what the system does today. Everything here is subject
to [@DISCLAIMER.md](./DISCLAIMER.md).

## [Unreleased]

### Added

- **The repository is licensed under [MIT](./LICENSE).** It had been public with
  no license. Beyond what GitHub's Terms of Service allow on GitHub itself
  (viewing and forking), that grants no right to use, modify or redistribute
  it. `package.json` declares `"license": "MIT"`. The external specifications
  reproduced under `static/refs/` keep their sources' terms, and a file that
  states its own license keeps it (`idea-lineage-v2.ttl` is CC-BY-4.0).

- **[SECURITY.md](./SECURITY.md), [CONTRIBUTING.md](./CONTRIBUTING.md) and issue
  forms** (`.github/ISSUE_TEMPLATE/`). The repository is public, but it had no
  disclosure channel, no contributor entry point, and no statement of which
  CLAUDE.md rules bind people rather than agents. SECURITY.md also lists what
  the development defaults are and what to change before exposing the stack.
- **`make env`** (`scripts/init-env.mjs`): creates `.env` from `.env.example`
  and generates any missing signing secret or PII key. It never overwrites a
  value the operator set and never prints one. `docker-build` and `docker-up`
  depend on it.
- **PII key rotation:** `PII_ENCRYPTION_PREVIOUS_KEYS_BASE64` lists decrypt-only
  keys. Reads try the current key, then each previous key; writes always use
  the current one. Before this, changing the key silently omitted every PII
  field written under the old one.

- **`test/routes/skill-frame-walkthrough.test.ts`** checks the skill's
  calls, not just the names in it. Every ```http request in the skill is checked
  against the served OpenAPI document: the route exists, each field is accepted,
  required fields are present, enum values are legal. Every recipe and refusal
  sequence is run against the write path and asserted on `code`, `law`,
  `violations[].rule` and `remediation.action`.
  `test/architecture/skill-frame-drift.test.ts` now reads the `references/`
  files too, checks the FRAME codes the skill names (`V:*`, `TM-*`, `TO:*`,
  `FR:*`…), keeps `SKILL.md` within 500 lines, and fails on a reference file
  that `SKILL.md` never links.

### Changed

- **BREAKING — the problem verdict is bound to the evidence graph
  ([ADR-0035](./docs/adr/0035-verdict-bound-to-the-evidence-graph.md)).**
  An audit of the RH-artifact ledger found V:SOL reachable from authored rows
  alone: a clause flipped to `CS:SAT` by hand and a free-text GT-3 record.
  - A verdict-critical `CS:SAT` now counts only while the claim the clause names
    is VRF or DRV, active and not quarantined. Otherwise it counts as `CS:UCK`
    and the basis says so. Storing an unbacked one is refused
    (`clause-satisfaction-unbacked`, law `FRAME:problem-verdict`), with a
    remediation that names what is missing.
  - Only a GT-3 record naming a trial of the problem whose canary battery passes
    in both directions can carry V:SOL. The sweep's own per-demotion GT-3
    records used to satisfy the gate and no longer do.
  - The verdict is re-derived when a bound claim moves (PATCH, delete,
    quarantine and release, dedup supersession) and on every sweep, without
    writing when nothing changed. `ProblemVerdictChanged.trigger` gains
    `claim-recompute` and `sweep`. Stored verdicts from before this change
    converge on the next sweep of the problem.
- **BREAKING — the per-claim confidence band no longer ranks ungated statuses
  above DRV.** RCL and ASR move from `high` to `low`; no status maps to `high`.
  Neither is admitted through an evidence gate, and DRV is.
- **BREAKING — an authored evidence strength may not exceed its type's tier**
  (`evidence-strength-cap`, law `ADR-0011:evidence-strength`), and `E:AUT`
  ("authority without proof") defaults to `cited` instead of `checked`.
- Migration `0055` (data only) re-derives stored confidence bands and lowers
  over-tier strengths. Claims' `write_path` is preserved.

- **The `frame-problem-solving` skill was rewritten from what the API
  actually does.** Every identifier in it was real, so the drift guard passed,
  and an agent following it still could not finish a session. Running each
  documented call against the write path found:
  - **Refuting a claim was impossible as described.** `RFT` alone is an illegal
    state; the server requires `lifecyclePhase: "SUP"` in the same write. The
    skill named neither.
  - **Deriving a claim was missing.** A justification set promotes nothing:
    `DRV` needs the claim's own `E:DRV` evidence. The skill implied the set was
    enough.
  - **Closing a session was impossible as described.** It said to record a
    `verdict` or `terminationReason` and named no value of either; the
    resumption handoff was never mentioned.
  - **Resolving a contradiction was overstated.** `resolve-conflict` lifts the
    quarantine and records the outcome. It refutes and supersedes nothing.
  - **A new claim arrives `ASR`**, the server grades evidence strength from its
    type, a second assessment of the same claim is `ER:DUP` (re-disposing is a
    `PATCH`), and a status change without `changedByAgentId` is refused. None
    of this was in the skill.
  - **"The API enforces the discipline" was not true of every rule.** A
    cited-only claim reaches `VRF`, `RCL` needs no citation, a session's
    verdict is unchecked, a quarantine does not block a close, and a closed
    session still accepts writes. The skill now lists these as rules the agent
    keeps, and a test pins each one, so the list is corrected when a gate
    closes a gap.

  `SKILL.md` keeps the session loop and one recipe per move (prove, derive,
  refute, supersede, cite, void, contradict, attempt, sweep, close). Detail moved
  to four files it links and an agent loads only when needed: `refusals.md`,
  `attempts-and-frontier.md`, `multi-agent.md` and `ledger-integrity.md`.

- **Documentation reorganized by purpose** — see [docs/README.md](./docs/README.md).
  `docs/` held 30 loose files and the README duplicated most of them:
  - The README repeated every ADR as a paragraph, and the index repeated each
    one again as an essay. Both are gone; the index has one line per ADR, the
    ADR is the authority, and this changelog keeps the per-release detail.
  - The README is now an entry point (what it is, start here, quick start,
    where to go). Its reference material moved to
    [docs/reference/http-api.md](./docs/reference/http-api.md) and its build and
    task-runner material to [docs/guides/development.md](./docs/guides/development.md).
    The CRUD-inventory drift check follows the inventory
    (`CRUD_INVENTORY_DOC` in `scripts/check-doc-drift.mjs`).
  - Five multi-agent guides (optimistic-concurrency, premise-sessions,
    session-review-queue, coordinating-agents, derived-agent-trust) merged into
    [docs/guides/multi-agent.md](./docs/guides/multi-agent.md), which opens
    with the one "which mechanism guards what" table three of them half-restated.
  - `reconciliation.md` and `ledger-provenance.md` merged into
    [docs/guides/ledger-integrity.md](./docs/guides/ledger-integrity.md). They
    explained the backstop coverage twice, and both still described as future
    what had shipped: "no route in front of it yet" (A5 shipped in 9.4.0) and
    "preventing the write is A9's problem" (A9 shipped in 9.6.0). Both quoted
    `withBackstop: 3`; it has been 4 since C2's ADR-0029 trigger.
  - Folders: `guides/`, `reference/`, `product/`, `architecture/`, and, for
    records kept verbatim apart from link maintenance, `adr/`, `history/` and
    `audits/`. Every link, source comment, test path and the state-diagram
    generator's output path were rewritten to match. `LAW_REGISTRY` C5's
    `source`, served by `GET /frame/laws`, now names the architecture doc's new
    path.
  - CLAUDE.md's Project Overview was still the template placeholder ("Project
    Name — brief description"); it now describes this repository.

### Removed

- **Data that no code, test, build step or document reads.** The tree had
  accumulated session data next to the code it describes:
  - `_tmp/` — a Heesch-problem export (`problem-e7508b4b-2026-08-14*.json`) and
    its one-off analysis script, swept into an unrelated demo fix (7b9751e).
    Untracked, kept on disk; `_tmp/` is now ignored as a whole rather than by
    four hand-listed subdirectories.
  - `frame-skill.tar` — a stale copy of
    `.claude/skills/frame-problem-solving/SKILL.md`, which is tracked and newer.
  - `static/fixture/AE-relativity.pdf` (1.1 MB) — no fixture, test or script
    referenced it; `relativity-instance.json` is the fixture tests load.
  - `scripts/fonts/` (1.1 MB) — orphaned when the dossier generator and its
    `build:dossier-fonts` script were deleted.
- **Zod schemas for the twelve removed operations** in `src/generated/types.ts`:
  the six claim-transition commands, `CreateProblem`, `ProposeClaim`,
  `CreateFact`, and `GetProblem`/`GetClaim`/`GetFact`. Nothing imported them. The
  only callers were eight tests (`test/{CreateProblem,ProposeClaim,…}.test.ts`)
  that checked the schemas parse, which kept unreachable code covered. Both are
  gone, along with the spec-era `Problem`/`Claim`/`Fact` entity schemas and the
  enums only they used. `Claim` carried the
  `proposed`/`verified`/`retracted` vocabulary that README says no longer exists
  under frame_core. The served OpenAPI document is unchanged: `register.ts`
  already pruned these operations at registration.

### Fixed

- **The documentation index was wrong.** It said every document under `docs/`
  was listed, but eight were not. It listed `erd.svg`, a gitignored file. It
  labelled ADR-0025 as "ADR-0026". And it left
  `ledger-integrity-plan.md` dangling below its footer as "NOT STARTED".
- **The ledger-integrity plan's own banner said NOT STARTED** while its execution
  ledger read "PLAN COMPLETE (A1-A10)". The banner is corrected and says so.
- **`uniqueBy` compared only the last key field.** The create gate chained one
  `.where()` per field, and Drizzle replaces the previous condition on each
  call. A composite key such as SessionAssessment's
  `(frameSessionId, claimId)` therefore became `claimId` alone, so a second
  session was refused (409) when it disposed a claim another session had
  already disposed. That broke methodic doubt: each session must form its own
  disposition. The gate now ANDs every field in one `where()`
  (`test/routes/unique-by-composite.test.ts`).
- **An exact-hash duplicate create returned 500, not 409.** This only happened
  on real Postgres. The `exact_hash` audit row names the refused candidate as
  its `source_id`, and that candidate is never inserted, so
  `stamp_deduplication_result_tenant_id` (migration 0022) found no source row
  and raised. Migration **0054** lets an `exact_hash` row take its tenant from
  the target row: the existing duplicate the refusal names. A caller-supplied
  tenant is still never trusted, and under RLS the lookup sees only the
  writer's own tenant. Separately, the audit row was written inside the request
  transaction, which the 409 rolls back, so the record of *why* a write was
  refused was always lost. It is now written after the rollback, in its own
  tenant transaction, on a best-effort basis: a failure to record it is logged
  and never replaces the 409.
- **Every database FK violation and serialization failure was a 500.**
  drizzle-orm 0.44 wraps driver errors in `DrizzleQueryError` and keeps the
  Postgres error on `cause`. The translators that map SQLSTATE `23503` to
  `reference_not_found` (RI-2) and `40001`/`40P01` to `version_conflict`
  (ADR-0021) read `code` off the wrapper, so they never fired against a real
  database. They now find the SQLSTATE anywhere in the `cause` chain. Their
  tests had passed bare error objects, a shape the driver never produces.
- **`FrameSession.resumptionId` is now a `STRICT` reference** (it was
  `ADVISORY`). The column has always had an FK to `resumptions`, so a dangling
  value could never be stored. ADVISORY ("may dangle; accept and warn") let it
  through the gate to the FK, which surfaced as a 500. An unknown
  `resumptionId` on `POST` or `PATCH /frame-sessions` is now a 422 `ER:REF`
  naming `resumptions` (`remediation.action: create_referent`). A resumption is
  written when the prior session closes, so there is no forward reference to
  allow for. Proved on real Postgres by
  `test/integration/refusal-envelopes.postgres.test.ts`.

### Security

- **The default stack could be taken over by anyone who had read this
  repository.** `docker-compose.yml` fell back to a committed
  `AUTH_ACCESS_TOKEN_SECRET`, which signs `local.*` bearers including
  `ops_admin` ones (ADR-0025), and to a committed PII key. It also published the
  API, Fuseki (`admin/admin`) and Postgres (`postgres/postgres`) on every
  interface. Only the tunnel preflight refused the default secret; the server
  accepted any non-empty value. Now:
  - every published port binds to `127.0.0.1`;
  - compose has no fallback for either secret, and refuses to start until
    `make env` (or the operator) provides them;
  - the server refuses to boot with any value this repository has published,
    and, with `NODE_ENV=production`, with a signing secret under 32 characters
    or a PII key that does not decode to 32 bytes
    (`src/application/auth/deployment-secrets.ts`, checked before migrations);
  - `scripts/seed-hadamard-668.mjs` and `scripts/e2e-live-resolve.ts` no longer
    fall back to the old secret.

  **Upgrading an existing stack:** run `make env`, then
  `docker compose up -d --force-recreate`. Tokens signed with the old secret stop
  verifying, so log in again or mint new ones. `make env` lists the former PII
  key in `PII_ENCRYPTION_PREVIOUS_KEYS_BASE64`, so Agent PII written under it
  stays readable. Fuseki and Postgres keep their development passwords; they are
  now reachable only from the host and the compose network.
- **Route tests timed out under load.** The route harness builds pg-mem and
  replays every migration inside the first test of each file, which takes about
  4.4 s in isolation against vitest's 5 s default. Full runs lost 4–18 of those
  tests to timeouts, a different set each run, and every one passed in
  isolation. `testTimeout` is now 20 s, with the reason recorded in
  `vitest.config.ts`.
- **CI was red at HEAD** on four gates. `npm run lint` had three errors: an
  assignment inside an expression in `crud/register.ts`, and a duplicated
  `falsifier` key in two test helpers. In both helpers the later value had
  always won, so that is the one kept.
  `check:docs`, `check:doc-graph` and their two architecture tests failed on
  links to `SURFACE_GAP_AUDIT.md` and `BEST_PRACTICES_ALIGNMENT.md`, which
  4c87868 deleted from the root while source comments, tests, CI and ADRs
  0003/0006 still cite them by finding number.
- **The real-Postgres proof step could not pass on a fresh cluster**, which is
  the only kind CI provides. Each suite migrates its own database, but
  migration 0022 creates the cluster-global role `problem_studio_app` with a
  check-then-act. Vitest runs the suites in parallel, so on a fresh cluster all
  six saw "no role" and tried to create it; five failed on
  `pg_authid_rolname_index`. A long-lived local database already has the role,
  so the race never opened there. That is how 81a28d5 could record "All 6
  Postgres suites green" for a step that fails in CI. The suites now migrate
  through
  [`migrateFreshDatabase`](./test/_helpers/migrate-fresh-database.ts), which
  holds a Postgres advisory lock so only one suite migrates at a time per
  cluster. 0022 is left untouched: deployed databases have already recorded it
  as applied, and production runs it once.
  `test/architecture/postgres-proofs-migrate-serialized.test.ts` runs in the
  default suite, with no database, and fails if a proof suite calls drizzle's
  `migrate()` directly. Verified on a fresh `postgres:16`: 59 passed and 5
  skipped. Three of the skips need `FUSEKI_URL`; the other two are
  `skipIf(realPostgresUrl)` placeholders that only run when no database is
  configured.
- **Those two audits are restored under [docs/audits/](./docs/audits/)** and
  indexed in [docs/README.md](./docs/README.md). Deleting the document a
  `// SURFACE_GAP_AUDIT §4.1` comment points to leaves the reason for the code
  unreadable. `drift-risk-map.{md,svg}` stay deleted, because they are
  gitignored generated output that the drift-risk-map skill regenerates.

## [9.11.0] — 2026-08-15

Three releases of guards that did not run, then ran too narrowly. These five
ran, passed, and were pointed at half their subject. See
[ADR-0034](./docs/adr/0034-shapes-numbers-and-surfaces.md).

### Fixed

- **Twelve operations described a response they did not send.** OpenAPI↔router
  parity is bidirectional and self-checked — and compares **paths and methods**,
  never shapes. Six operations (the whole `/admin/*` fleet surface) declared a
  200 with no schema at all, so every generated client typed them `unknown`;
  four returned undeclared fields; and `/frame/laws` dropped `fullBackstops` and
  `unbacked` — the two numbers that say how thin the law coverage is, in a
  report whose purpose is not overstating it.
- **`next_cursor` never existed.** `ListClaimsForProblem` and
  `ListStudiosForProblem` declared `next_cursor` and marked it **required**
  while every handler returns `nextCursor`. A strict consumer rejected every
  page; a lenient one silently lost pagination. `/problems/{problemId}/sources`
  had it right the whole time, one declaration away.
- **Half the SDK's public surface was unguarded.** `docs:api:check` named three
  packages by hand while the workspace publishes six. `@problem-studio/sdk-types`,
  `sdk-schemas` and `mcp` shipped with no API report at all — ~31,000 lines of
  public surface, the entire generated type set among them. All six are now
  filtered, configured and pinned.
- **An ADR number is an identity, and nothing checked it.** The doc guard
  asserted indexed-ness only. Two concurrent sessions each wrote an "ADR-0031"
  during this work; every citation of it would have named two decisions.
- **An audit exemption that could never fire.** `src/application/crud/factory.ts`
  was exempted from file-level audit parity, but the rule skips any file that
  mentions the audit helper — and factory.ts calls it. The entry was inert.
  Removed; its reasoning is kept as prose, and its branches are covered by the
  block-level rule instead.

### Added

- **`test/architecture/response-shape-parity.test.ts`** + `response-shape.ts` —
  issues 27 non-CRUD reads and holds each answer against the published schema:
  undeclared properties, missing required properties, and a declared media type
  that matches what was served. Asserts its own reachability, because a
  probe-based rule fails open when the probes stop landing. Adds the structural
  invariants parity never asserted: unique and present `operationId`, and path
  parameters declared exactly where they are used.
- **`tools/pipeline-check/surface-coverage.test.ts`** (frame-sdk) — every
  published package must be filtered by the surface gate, configured for
  api-extractor, and carry a report that is not a stub. api-extractor *creates*
  a missing report and warns, so absence read exactly like agreement.
- **ADR number identity in `check:docs`** — number uniqueness, `title:` agreeing
  with the filename, and every `ADR-NNNN` citation in docs **and `src/`**
  resolving to a real file.
- **A reverse-direction check that removes the exemption and requires the rule
  to bite**, instead of asking the weaker question of whether the file still
  mentions an epistemic column.

## [9.10.0] — 2026-08-15

Two commitments FRAME-VISION makes and the implementation did not keep. Both
additions are **report-only** — they make a question askable that had no answer
in the schema, and change no write path.

### Added

- **`evidence.trialId` — the execution that produced this evidence.** The vision
  preserves *"the path that produced the conclusion"* and enumerates *"every
  execution"*. `trial_artifacts` already bound an execution to its outputs and
  claims bound to evidence; **nothing bound evidence to a run.** So thirteen
  `E:CMP` rows behind one trial and thirteen hand-typed assertions were the same
  shape in the database, and no query separated them.

  Nullable (a hand derivation, an import or a citation has no execution),
  STRICT and problem-scoped (naming a trial that does not exist, or one from
  another problem, is worse than naming none), and **`ON DELETE SET NULL`, never
  `CASCADE`** — evidence is the record that something was believed on a basis,
  and deleting the basis must not erase the belief.

- **`trials.canaries` — the battery that validated the verifier.** FRAME-VISION
  §Verifiers are claims too requires *"canaries in both directions — accept
  known-good inputs, reject known-bad ones"*. Nothing recorded one, so `checked`
  evidence was admitted on the strength of its **type label**: the grade asserts
  a *kind* of work, never an *instance* of validated work.

  Typed (`[{ name, direction, passed }]`), not free jsonb — an untyped field
  would accept anything and the lint would be reading noise.

- **Two sweep lints**, beside the existing ADR-0011 pair:
  `unlinkedExecutionEvidence` (execution-backed evidence naming no run) and
  `canaryBatteries` (`absent` / `incomplete` / `failing`). A one-directional
  battery is `incomplete` — accepting known-good proves only half; a battery with
  a wrong answer is `failing`, which outranks `incomplete` because the wrong
  answer is the louder fact.

### Notes

- **Neither gates, deliberately.** The vision's own rule is that *"the discipline
  distinguishes what it can make unrepresentable from what it can only make
  reviewable"*. A gate would refuse back-dated evidence, imports and citations;
  and implementing the vision's inheritance rule (a battery-less verifier makes
  everything it proved `open`) before the field is populated would retroactively
  unsupport **every trial ever recorded** — a migration disguised as a principle.
  Record, measure, then decide.
- `EXECUTION_BACKED_EVIDENCE` is narrow on purpose: `E:CMP` and `E:ENM` only.
  `E:PRF` may be a hand derivation and `E:REF`/`E:AUT` are citations — a wider set
  would report legitimate evidence and train its reader to ignore the lint.
- These are **not** new entries in `LAW_REGISTRY`. A law needs a gate (ADR-0028's
  parity guard enforces that); these are lints, and `falsifierLint` /
  `uncertifiedNegatives` are the precedent.

### Migration

`drizzle/0053_melted_firebrand.sql` — two nullable columns and one foreign key.
Additive; no existing row is touched.

**Expect existing data to appear in both lints, and do not backfill.** Evidence
written before the link existed has `trial_id = NULL` and will be reported when
its type is `E:CMP`/`E:ENM`; trials written before the field existed appear under
`canaryBatteries.absent`. That is correct — the link genuinely is unknown for
those rows. Guessing a value would fabricate exactly the provenance this release
exists to make honest.

## [9.9.0] — 2026-08-15

ADR-0031 closed the guards that did not run. These are the ones that ran,
passed, and checked less than their name said. See
[ADR-0032](./docs/adr/0032-contracts-that-cannot-drift-quietly.md).

### Fixed

- **Ten fields the service returns were missing from its published contract.**
  `serializeRow` emits every non-null column; the read schema declared the
  create schema plus `serverReadFields`. Everything outside that union was sent
  by the server and dropped — silently — by every generated consumer schema,
  because they are non-strict. Now declared: `tenantId` (all 46 entities, from
  the column rather than 46 hand-written copies), `canonicalForm`,
  `canonicalHashValue`, `deduplicationConfidence` and `deduplicatedAt` on
  `Claim` and `Fact`, `Work.externalId`, `Quotation.resolvedAt` /
  `resolvedMatch` / `resolvedDigest`, and `FrameSession.revalidatedAt`.
- **The SDK pin-lag tripwire no longer skips in the SDK's CI.** It read
  `../problem-studio/.git`, which exists on a developer machine and never in
  `frame-sdk`'s pipeline. It now resolves the server's latest release from a
  sibling checkout OR the remote, and `REQUIRE_PIN_FRESHNESS=1` makes an answer
  it could not obtain a failure instead of a pass. "Unreachable" and "no
  releases published" are now different answers.
- **A release signals the SDK.** Nothing here produced anything for `frame-sdk`
  to read; re-pinning was a manual prompt. `v*` tags now publish the served
  `openapi.json` and a `spec.meta.json` in the SDK's exact shape, and the
  emitter refuses when the tag, `package.json` and `info.version` disagree.
- **Audit parity is asked per branch, not per file.** The scan asked whether a
  FILE ever mentions `recordSystemClaimMutation` — which is how A5's quarantine
  action shipped unaudited while its sibling branch audited. The AST rule found
  two epistemic writes in `reconcile.ts` that no line-oriented scan had seen,
  because the `.set({ … })` spans several lines.

### Added

- **`test/architecture/read-contract-completeness.test.ts`** — every column a
  read returns must be declared, or declared unpublished with a reason; and a
  declared property that is neither a column nor a derived field is the contract
  promising what no read can produce. The static rule's premise is verified
  against a live request rather than assumed.
- **`test/architecture/harness-binding-order.test.ts`** — no test that uses the
  pg-mem harness may statically import its way to `src/generated/db.ts`, which
  binds the drizzle singleton to a real localhost DSN before the harness can
  inject pg-mem. Previously a memory note; now a failing test.
- **`test/architecture/audit-parity-blocks.test.ts`** + `audit-parity-ast.ts` —
  block-level audit parity over the TypeScript AST, using the compiler already
  in `devDependencies` rather than adding ts-morph.
- **`test/architecture/spec-release-signal.test.ts`** + `emit-spec-release.mjs`
  + `.github/workflows/release.yml` — the release artifact the SDK pins against,
  and the guard that keeps the workflow wired to it.
- **`AUDIT_EXEMPT_BLOCKS`** in `src/domain/law-parity.ts`, keyed `path#function`
  so an edit above a write cannot silently retarget an exemption.

### Known

- The remote pin tripwire is **in place and not yet load-bearing**: this repo's
  release tags have never been pushed, so `git ls-remote --tags` reports none and
  the check correctly reads "nothing to lag behind". It becomes a real comparison
  on the first published release. ADR-0032 §5.

## [9.8.0] — 2026-08-15

A drift audit found this repository well guarded and the residual risk
concentrated in one shape: **guards that exist, are correct, and do not run.**
All three CRITICAL findings were of that kind — no missing test, three broken
feedback paths. See
[ADR-0031](./docs/adr/0031-guards-that-run.md).

### Fixed

- **55 real-Postgres assertions now run in CI.** The pipeline stood up a
  Postgres 16 service and pointed **one file** at it, so the adversarial-bypass
  suite, the A9 backstops, the S3 race proof and the A3 write-path proof never
  executed there — and did not fail, because a gated suite reports as
  *skipped*. The step now runs `npm run test:postgres` over every
  `test/integration/*.postgres.test.ts`.
- **A missing database is now a failure, not a skip.** All five proof suites
  gate through one shared helper. With `REQUIRE_REAL_POSTGRES=1` — set by the CI
  step that provides the service — an absent `REAL_POSTGRES_DATABASE_URL` fails
  and names what is missing. Skipping stays the default for a developer without
  a database.
- **"Every tenant-owned table" now means every tenant-owned table.** The RLS
  proof iterated a hand-written 54-entry array while the schema declared 62.
  The list is derived from drizzle metadata; the eight tables outside the proof
  are declared with a rationale and checked in both directions.
- **Two tenant-owned tables nothing had ever checked.** `idempotency_keys` and
  `tenant_deletion_certificates` map a `tenant_id` column through a differently
  named drizzle property, so every property-name-based derivation — including
  the previous guard in `saas-readiness-architecture.test.ts` — silently
  excluded them.

### Added

- **`test/architecture/postgres-proofs-run-in-ci.test.ts`** — reads `ci.yml` and
  `package.json` as data and fails if any proof file stops being selected by a
  step that provides a database, or if a suite grows its own silent-skip gate.
  Runs in the default suite; needs no database.
- **`test/architecture/tenant-rls-completeness.test.ts`** — partitions the
  tenant-owned tables into proven and exempt, requires a substantive rationale
  per exemption, verifies each proven table's `ENABLE`/`FORCE`/policy in the
  migrations, and fences each exempt table to the control-plane modules its
  rationale covers.
- **`test/architecture/plpgsql-column-refs.test.ts`** — folds `drizzle/*.sql`
  into the triggers the database ends up running and resolves every `NEW.`/
  `OLD.` reference, aliased column and trigger argument against `schema.ts`. A
  column rename in a PL/pgSQL body previously type-checked, migrated, kept the
  drizzle snapshot chain intact and passed the whole pg-mem suite.
- **`make test-postgres`** — the full real-Postgres proof set; `make verify`
  mirrors the widened CI step.

### Known

- The eight RLS-exempt tables have no policy *and* are granted to
  `problem_studio_app` by `0025_grant_app_role_infra_tables.sql`. The fence
  above is an application-layer argument, not a database one. ADR-0031 §5
  records the hardening (non-FORCE `ENABLE ROW LEVEL SECURITY`) as **open**.

## [9.7.0] — 2026-08-15

A reported session solved three deliverables and read back a frontier saying
**nothing had been tried**. Three defects, one signature: an unhandled case
silently became a confident claim. See
[ADR-0030](./docs/adr/0030-solved-directions-on-the-frontier.md).

### Fixed

- **A solved direction no longer reads as untried.** `trialToFrontierStatus`
  had no case for `TO:SOL` and fell through to `FR:UNT`, so a solved trial and
  a direction nobody ever attempted were the same value in the read model.
  `TO:SOL` now derives the new `FR:SOL`.
- **`TO:DEF` obeys TRAIL RULE TO-5.** "TO:DEF preserves the strategy as VIABLE
  on the frontier" was spec-mandated and silently contradicted by the same
  fallthrough; it now derives `FR:VIA`.
- **Trial outcomes reach the frontier through their direction.** `trials.discharges`
  is a STRICT FK to `directions(directionId)` (ADR RI-4), but `deriveFrontier`
  matched it against **construction** ids and dropped every miss. Outcomes only
  landed when an author happened to give a direction its construction's id — an
  undocumented coincidence. **Everywhere else, every outcome vanished, `TO:EXC`
  and `FM:SUN` included: dead routes read as untried.** A new
  `directions.construction_id` closes the chain, with the direct-id match kept as
  a fallback so existing instances are unaffected.
- **Unhandled outcomes stop masquerading as `FR:UNT`.** `trialToFrontierStatus`
  returns `FrontierStatus | null`; `null` means "moves nothing", which is a
  different fact from "never attempted". `TO:SUP` and unrecognised codes return
  it, and every member of `TRIAL_OUTCOMES` now has an explicit case.
- **The frontier response enum is derived, not transcribed.** It was a
  hand-copied six-value list in the OpenAPI injection — the exact mechanism by
  which a new status could ship in the domain and not in the contract.

### Added

- **`FR:SOL`** — a seventh frontier status, the terminal state of a direction a
  trial has discharged. FRAME's only extension to the frozen TRAIL v0.1.0 value
  set, declared as such by `npm run gen:frame-trail-align`
  (`trail:FrontierStatus rdfs:subClassOf frame:FrontierStatus  # FRAME-only: FR:SOL`)
  and never backported into `trail.ttl`. Absorbing, and it dominates `FR:DED`:
  `TO:SOL` requires EPCL `V:SOL` on every targeted clause while `TO:EXC` only
  claims inapplicability, so a verified solution is the counterexample to its own
  exclusion. Both trial ids stay in `basis`, so the contradiction is inspectable.
- **`deriveDirectionFrontier` + `directionFrontier` on `GET /problems/{id}/frontier`.**
  `directions.status` is an authored column moved only by the watch-delta path,
  shadowing a frontier the records already imply — the ungated mirror layer
  `FRAME-VISION.md` forbids. The derived value is now returned beside it as
  `status`, with `storedStatus` echoing the column and `drift` flagging
  disagreement. The disagreement is **named, not eliminated**; eliminating it
  means removing the authored column, which is a breaking change left to the
  operator.
- **`directions.constructionId`** on the write surface — STRICT and
  problem-scoped, so a direction cannot name a construction from another problem.

### Migration

`drizzle/0052_late_logan.sql` adds the `FR:SOL` enum value and the nullable
`directions.construction_id` FK (`ON DELETE SET NULL`). **No backfill runs.**
Existing rows keep `construction_id` NULL and continue to resolve through the
direct-id fallback; a NULL is the truthful record of "nobody has stated which
construction this direction attacks", and inferring it from an id coincidence
would be an asserted value dressed as a derived one. Set it explicitly with
`PATCH /directions/{id}` where the edge matters.

Consumers that exhaustively switch on the six old `frontier_status` values need
a `FR:SOL` case; typed consumers get a compile error, untyped ones do not.
`GET /problems/{id}/frontier` gains a required `directionFrontier` key.

## [9.6.0] — 2026-08-15

Ledger-integrity plan steps A9–A10 — **the last two**. Catching becomes
preventing for the rules a database can hold, and "periodically revalidates
broadly" stops being aspirational.

### Added

- **A database backstop for the evidence-existence half of C2.** A deferred
  constraint trigger refuses a `VRF`/`DRV` claim with no non-voided supporting
  evidence, and an `RFT` claim with nothing contrary. Postgres itself now rejects
  three of the eleven bypasses A8 manufactures.

  **Strictly weaker than the application gate, deliberately.** It checks
  existence, never grade, strength or the verification record — reimplementing
  that grammar in PL/pgSQL would create a second authority on evidence whose
  drift from the first would be invisible to TypeScript.

  **`DEFERRABLE INITIALLY DEFERRED`**, because every legitimate writer creates
  the claim before its evidence — the demo cloner by FK order, the API across
  requests. Deferred to commit it sees the transaction's final state, which is
  also what the law is actually about.

- **A scheduled reconciliation worker.** Both the sweep and reconciliation were
  endpoints: nobody ran unless a caller asked, so the window between a bypass
  being written and anyone noticing was unbounded.

  **Off by default** (`RECONCILE_WORKER_ENABLED`), **bounded** by a per-tick
  budget that reports what it skipped, **observable** via
  `frame_reconcile_worker_runs_total`, a duration histogram and a
  `reconcile.tick` record, and **unable to escalate**: it reads
  `RECONCILE_ENFORCE_ENABLED` exactly as the route does. It never throws — a
  worker that dies inside `setInterval` stops checking the ledger while the
  metrics keep reporting whatever they last reported.

  `runReconciliation` was extracted from the route so the worker executes exactly
  what a caller does; a parallel implementation would drift between what a caller
  sees and what runs unattended.

### Configuration

`RECONCILE_WORKER_ENABLED` (off), `RECONCILE_WORKER_INTERVAL_MS` (900000),
`RECONCILE_WORKER_BUDGET` (10). Documented in `.env.example`.

### Migration

`drizzle/0051_claim_evidence_backstops.sql`. Adds a function and a deferred
constraint trigger; touches no data and validates no existing row.

**Decision I2 is resolved without an operator toggle.** The check fires only when
`quality_status` is *becoming* gated — on insert, or on an update that changes
it. So a deployment holding legacy unsupported rows can still touch them, a
correction (`→ OPN`) is never blocked, and nothing can newly become unsupported.
Reconcile-then-enable is still good operational advice; it is no longer a
precondition.

### Changed

- **A raw `INSERT` of an unsupported `VRF`/`DRV`/`RFT` claim now FAILS.** That is
  the point, but any out-of-band tooling that seeds such rows — fixtures,
  imports, ad-hoc scripts — must now insert the evidence in the same transaction.
- Three of A8's bypasses were **inverted rather than deleted**: they now assert
  prevention. A bypass that stopped being possible is the most valuable thing
  that suite can record, and a regression reopening one would otherwise look like
  a passing detector test.

### Notes

- **Worker rotation is in memory, and the cost is stated.** A
  `problems.reconciled_at` column was built for this and removed: it bought a
  migration, a public server-set field and a pg-mem/Postgres divergence for what
  a round-robin cursor answers exactly. **A restart resumes from the beginning of
  the cycle** — coverage over successive ticks is still complete, it is simply
  not resumed mid-cycle.
- **Decision I5 (retention), partly answered by design:** findings do not
  accumulate per run — the partial unique index means a report-only tick over an
  unchanged ledger writes nothing — and audit rows appear only when state
  actually changes. Retention of *resolved* findings and of the audit log over
  years remains a policy question, recorded as open rather than declared solved.
- **What the completed plan does not claim.** Eleven of fifteen laws still have
  no detector and are reported as unchecked, not clean. Four have a partial
  backstop and **none is fully held** — `fullBackstops` is still `0`. Enforcement
  and the worker are both off by default.

## [9.5.0] — 2026-08-15

Ledger-integrity plan steps A7–A8: the "prove it" pair. A7 makes a half-wired law
a build failure; A8 tests the detector against the adversary it was built for.
**A7 found three unaudited mutations, one of which this plan introduced two
releases ago.**

### Fixed

- **Quarantine was epistemic state that nobody audited.** ADR-0014 makes a
  quarantined claim *unusable as a premise* — a fact about its standing, not a
  flag — and three paths were setting or clearing it with no audit row: the
  conflict gate imposing it, conflict resolution lifting it, and **9.4.0's own
  reconciliation quarantine action**, added three steps after ADR-0026 closed the
  identical hole for the sweep. No human review caught that; the build-time guard
  did.

  Quarantine now has its own audit axis rather than being squeezed onto the
  lifecycle or quality columns — recording it on an axis it did not move would
  be a lie about what changed and would put quarantines in the results of anyone
  filtering for demotions.

### Added

- **The three-way parity guard.** Every law must have a gate, a
  detector-or-declared-exclusion, and a usable metric; every file that mutates
  epistemic state must route through the audit helper. Both are **pure functions**
  over their input, and the suite runs them against **ten deliberately broken
  registries to prove each rule bites** before trusting the one that says the real
  registry is sound — a static check that cannot fail is the characteristic
  failure mode of static checks.

  The nine undetected laws are **declared with reasons**, checked in both
  directions so a stale exclusion cannot mask the next real gap. That reverse
  check immediately caught an over-broad exemption written during this very step.

- **The adversarial bypass suite** — eleven illegal states written with **raw
  SQL** against real Postgres, one per divergence class, several of which **no
  request can produce** (the write gate refuses a cycle outright, which is exactly
  why a detector for it exists). Each is asserted visible in the persisted
  finding, the state view, the counter, and the audit row. Plus the negative: a
  legally-built problem reports zero — while still reporting the nine laws it
  cannot check.

### Changed

- **`SystemClaimMutation` requires an `axis` discriminator** (`"quality"` or
  `"quarantine"`). A compile-time break for out-of-tree callers, which is the
  intent: a caller must say which axis moved rather than leaving it inferred.
- `claim-audit-log` rows expose `previousQuarantined` / `newQuarantined`.

### Migration

`drizzle/0050_graceful_mach_iv.sql`. Two nullable boolean columns and a widened
`claim_audit_log_records_a_transition` CHECK so a quarantine-only row is
admissible. `NOT VALID` again: the new predicate is strictly weaker than the one
it replaces, so every existing row satisfies it by construction.

### Notes

- **The audit scan is file-level, and that is stated rather than glossed.** A file
  that mutates state somewhere and calls the helper somewhere passes — which is
  exactly how the reconciliation hole slipped past it. The static guard catches
  "this file never audits at all"; behavioural tests catch "this mutation does not
  audit". Both exist, and neither is presented as the other.
- **A vitest trap worth knowing:** an errored `beforeAll` reports its tests as
  *skipped*, not failed. The bypass suite first read `12 passed | 11 skipped` with
  nothing appearing wrong, because two of three sections were building databases
  the app singleton never connected to.
- **What this does not do:** it adds no enforcement. These states are still
  detected after the fact, not prevented — A9's backstops are what make some of
  them unstorable. What A8 does establish is that enabling A5's enforcement is now
  a defensible operator decision rather than a leap.

## [9.4.0] — 2026-08-15

Ledger-integrity plan steps A5–A6. Additive: the detector built in 9.3.0 can now
**run**, and one call finally answers "is this deployment healthy?".

### Added

- **`POST /problems/{id}/reconcile`.** 9.3.0 shipped `deriveConformance` as a
  pure function with nothing calling it — a detector nobody runs is a detector
  that does not exist. This runs it against a live problem, records every
  divergence as a conformance finding, and (enforcing posture only) acts.

  **Report-only by default** (decision I1), and enforcement is *not a client's
  decision*: `posture: "enforce"` additionally requires the operator to have set
  `RECONCILE_ENFORCE_ENABLED`. Asking for it otherwise is **refused with a 422**,
  never downgraded — a 200 reading `acted: 0` would look exactly like a clean
  ledger, which is the lie this plan exists to remove.

  Under enforcement: an unsupported claim is demoted to `OPN` — **never `RFT`,
  because unsupported is not false**; a claim whose *support* is inadmissible is
  quarantined rather than demoted; and a cycle is reported and acted on by
  nothing, since every member is equally implicated and demoting all of them
  could empty a problem over one bad edge. Every action writes an audit row with
  `systemActor: "reconcile"` and increments
  `frame_conformance_findings_total{law, rule, action}`.

- **`GET /problems/{id}/conformance-findings`.** What reconciliation has found,
  with `observedAt` (first seen, **never bumped** — the age is what separates a
  fresh bug from rot) and `resolvedAt` (closed when a later run no longer derives
  it). Findings are **closed, never deleted**: the record that it happened is the
  point.

- **`GET /system/state`** — the rules, the ledger, the divergence and the
  coverage in one authenticated, tenant-scoped call. Previously this needed three
  surfaces and a manual join, so nobody did it.

  The coverage section is what keeps the rest honest: a clean ledger and an
  unchecked law both produce zero findings, so `coverage.undetected` and
  `divergence.uncheckedLaws` are published beside the counts. **Read a law's
  absence from the findings as _unchecked_, never as _clean_.** Also reports how
  often each law has refused a write in this process, so a gate that has rotted
  into a no-op is visible.

- **`conformance_findings` table**, with full RLS, **seeded in the RLS proof**
  rather than merely listed (ADR-0023 found three tables that were listed and
  never seeded, so their isolation was *unproven*). Deliberately **not** a CRUD
  entity: the generic factory would give it `POST`/`PATCH`/`DELETE`, and a client
  able to delete a finding could erase the evidence of its own divergence. The
  reconciliation run is the only writer.

### Configuration

- **`RECONCILE_ENFORCE_ENABLED`** (default: unset/off). Documented in
  `.env.example`. With it unset, reconciliation reports and mutates nothing.

### Migration

`drizzle/0049_brown_earthquake.sql`. Creates `conformance_findings` with a
partial unique index on `(problem, law, rule, subject)` **where `resolved_at IS
NULL`**, so re-running cannot duplicate an open finding while the same divergence
recurring later is a new event with its own age. Adds the tenant-stamp trigger,
RLS policy and grants. Nothing existing is touched.

### Notes

- **The read model is scoped by an explicit tenant predicate, not by RLS alone.**
  Every other route reaches a problem row and calls `enforceTenant`; a
  tenant-wide aggregate has no such row, so RLS would be the only thing between
  one tenant's counts and another's. Found by a test, not by review — the pg-mem
  harness has no RLS, so the route showed another tenant's claims.
- **Unreviewed is counted per session against that session's own watermark.**
  Aggregating problem-wide is the exact bug ADR-0022 fixed.
- **What this does not do:** it still enforces nothing on the write path, and it
  acts only on the six laws the derivation can decide — the other nine remain
  unchecked and say so. A8 proves the detector against real bypasses; A9 adds
  database backstops.

## [9.3.0] — 2026-08-15

Ledger-integrity plan steps A3–A4. Additive. Closes a hole that existed in every
prior release, and **corrects a false statement shipped in 9.2.0**.

### Fixed

- **THE HOLE: the sweep changed epistemic state and wrote nothing to the audit
  log.** `claimAuditLog` recorded only *authored* transitions. The sweep demotes
  a claim from `VRF` to `OPN` — trusted knowledge losing its standing, the most
  consequential mutation this system performs — and wrote a gate record and an
  event and **nothing** in the one table that answers "who changed this claim".
  The trail was complete for every change an agent made and empty for every
  change the system made to itself.

  Part of it was structural: the table was born on the **lifecycle** axis and the
  sweep moves the **quality** axis, so `VRF→OPN` was literally inexpressible.
  `claimAuditLog` now carries both axes, and every system-derived demotion routes
  through one helper that records the actor, the causing **law**, the prior
  value, and why.

### Added

- **`claims.writePath`** — how a row reached the database. Stamped by a database
  **trigger** from the transaction's `app.write_path` (which `withTenant` now
  sets alongside tenant and role), so a row written on a raw connection reads
  `'direct'` and a direct writer **cannot launder it** by supplying `'api'`.
  Proved against real Postgres, including an outside `UPDATE` re-stamping a row
  that had arrived legitimately. Read-only: a client-supplied value is refused,
  because a writer that can set its own provenance provides none.

  This is **diagnosis, not prevention**. It does not stop a direct write; it
  turns "this row is wrong" into "this row is wrong *and* did not come through
  the API".

- **The conformance derivation** (`src/domain/conformance.ts`). Every law was
  enforced on the way *in*; nothing asked the opposite question — *given what is
  stored right now, does the record still support what the rows claim?* Pure
  function, no I/O, keyed by ADR-0024's law ids. Decides six laws across seven
  divergence classes, and **calls the write gates' own predicates** rather than
  restating them: a detector that disagrees with its gate is worse than no
  detector. `DETECTED_LAWS` is exported so the nine laws it does *not* decide are
  enumerable rather than implied.

- **Two CHECK constraints** on `claimAuditLog`: an audit row must record a
  transition on at least one axis, and must name **exactly one** actor — never
  both an agent and a system actor, never neither.

### Changed

- **`Law.backstop` is `{ constraint, scope, note } | null`** (was `boolean`), and
  `GET /frame/laws` reports `fullBackstops` beside `withBackstop`.

  **9.2.0 published `backstop: false` for all fifteen laws and `withBackstop: 0`.
  That was false.** Writing this release's migration surfaced 42 named CHECK
  constraints already in `drizzle/`, three of which hold FRAME laws —
  `claims_legal_frame_state` (a logically exact translation of
  `isLegalClaimState`), `claim_relationships_no_self_ref`, and
  `problems_solved_requires_full_confidence`. Claiming a gap that is partly
  closed is the same defect as claiming coverage that does not exist.

  A boolean also could not carry the fact that matters most: **each constraint
  holds part of its law and none holds all of it.** So `backstop` names its
  constraint and states what it does *not* hold, `fullBackstops` is **0**, and a
  test fails the build if a named constraint is absent from `drizzle/`.

- `ClaimAuditLog`'s write surface: `newState` and `changedByAgentId` are now
  optional; `previousQualityStatus`, `newQualityStatus`, `systemActor` and `law`
  are server-set read-only fields.

### Migration

`drizzle/0048_soft_unus.sql`. Additive: adds columns, relaxes two `NOT NULL`s,
adds two `NOT VALID` CHECKs (no table scan — every historical row satisfies
both), and installs the `claims_stamp_write_path` trigger. Existing rows keep
their lifecycle-axis values and `writePath` stays null until first written.
Nothing previously legal is rejected.

### Notes

- **What this does not do:** it enforces nothing new on the write path and acts
  on no divergence — `deriveConformance` has no route in front of it yet. A5
  executes it and records findings, A6 reports system state, A7 makes the
  gate↔detector pairing a build-time guarantee, A9 adds real backstops. A3/A4
  make divergence **derivable and attributable**.

## [9.2.0] — 2026-08-15

Opens the ledger-integrity plan (steps A1–A2). Purely additive: it makes the
system's own rules **legible and countable**. It does not yet make them
enforceable outside the HTTP write path — see "What this does not do" below.

### Added

- **The law registry — `GET /frame/laws`.** Every epistemic law this API
  enforces, as data, in one place. Before this, fifteen laws existed only as
  thirteen gate functions and fifteen scattered `law:` string literals: an agent
  that received `law: "VISION:methodic-doubt"` in a 422 had **nowhere to resolve
  it**. The route is public — resolving a refusal must not itself require a
  credential — and serves each law's title, the ADR or vision section that
  introduced it, the `violations[].rule` values it can emit, and the gate that
  enforces it. Derived from the same constants the write path uses, so it cannot
  drift; a unit test scans `src/**` in **both** directions and fails on a law
  emitted-but-unregistered *or* registered-but-emitted-nowhere.
  ADR: [docs/adr/0024-law-registry-and-enforcement-telemetry.md](./docs/adr/0024-law-registry-and-enforcement-telemetry.md).

- **Published coverage, including the gap.** `GET /frame/laws` returns
  `coverage: { total, withDetector, withBackstop, undetected }`. Today that reads
  **15 / 0 / 0** — nothing detects a violation written *around* a gate and no
  database constraint holds one. That is stated rather than left to be inferred
  from silence: a registry implying coverage it does not have would be the defect
  this plan exists to remove. Steps A4 and A9 fill those fields.

- **Enforcement telemetry.** Two Prometheus series on the existing `/metrics`
  endpoint:
  - `frame_law_refusals_total{law, rule}` — which law fired and which of its
    rules. Previously a 422 said *something* was refused and never *what*.
  - `frame_gated_writes_total{entity, outcome}` — the denominator, so a refusal
    count can become a **rate**. A gate whose refusal rate is flat zero is either
    unreachable or vestigial, and until detectors exist this is the only signal
    that tells them apart.

  Emitted from `handleError`, the one function every refusal passes through, so a
  future gate cannot be un-instrumented without bypassing the error handler. Each
  refusal also emits one structured `enforcement.refused` log record carrying
  `law`, `rule`, `code`, `remediation`, `status` and `requestId`, so a refusal in
  the logs joins to the request that caused it.

### Changed

- **`ErrorExtra.law` is typed `LawId | null`** (was `string | null`). A gate that
  emits a law outside the registry is now a **build failure** rather than an
  envelope an agent cannot resolve. Source-compatible for all fifteen existing
  emitters; a compile-time break for out-of-tree code constructing a `DomainError`
  with an unregistered law, which is the intended effect.

### Notes

- **The denominator is per-entity, not per-law**, and deliberately so: a write
  that passes five gates cannot say which one *would have* fired, so a per-law
  denominator would be invented rather than measured. An OCC refusal
  (`412`/`409` from a stale `If-Match`) does **not** move it — that write never
  reached a gate — though it is still counted under `law="none"`.
- **Label cardinality is bounded to the registry.** Never a claim id, never a
  tenant id; a counter is not a database.
- **What this does not do:** it enforces nothing new. A writer with a direct
  database connection can still produce states no gate would allow, and nothing
  yet detects it. A1/A2 make the laws legible and countable; A4–A9 make them
  checkable and held.

## [9.1.0] — 2026-08-15

Completes S1–S8 of the multi-agent readiness plan. Purely additive.

### Added

- **Advisory work leases.** `POST /leases` lets a session announce that it is
  working on a claim or direction, so two agents do not each spend an hour on the
  same search. A second acquirer gets `409 lease_held` (`ER:LSE`, new) naming the
  **holder and the expiry**, `retryable: true`, remediation `wait_retry` with
  `retryAfter` = seconds until it frees — so the agent can wait, work elsewhere,
  or proceed anyway. Also `POST /leases/{id}/renew`, `POST /leases/{id}/release`
  (holder only), and `GET /problems/{id}/leases` (live leases only).
  Guide: [docs/guides/multi-agent.md](./docs/guides/multi-agent.md#leases-and-the-session-feed).
- **A session-scoped event feed.** `GET /frame-sessions/{id}/feed` is a pull feed
  over the **existing** outbox, scoped to the claims that session has disposed —
  so an agent learns that a premise it accepted moved without re-reading a whole
  slate. Keyset cursor on `(occurredAt, id)`; an empty poll does not advance it;
  an unknown cursor is a `422` rather than a silent restart. `watchedClaims`
  makes an empty feed legible instead of suspicious.
- **`LeaseAcquired` / `LeaseReleased` events**, catalogued and served at
  `GET /frame/vocabulary`. A lease on a claim you are watching reaches your feed:
  "somebody just started work on your premise".

### Fixed

- **Three tenant-owned tables were in the RLS proof but never seeded.**
  `session_assessments`, `justification_sets` and (as added) `leases` were listed
  as tenant-owned, so the suite asserted against rows that did not exist and
  failed on the first of them — leaving every table after it unexercised. The
  real-Postgres RLS suite now passes in full.
  **Correction:** an earlier note in this project described that failure as a
  policy too restrictive to let a tenant read its own rows. That was wrong. The
  policies were correct; the proof was missing. The finding is "isolation was
  unproven for three tables", not "isolation was broken for one".
- **`String(dateObject)` drops milliseconds**, and that coercion was duplicated
  across four modules after ADR-0022. It now lives in `src/domain/time.ts` with
  both arms unit-tested, so the mistake has one place to be made and is already
  made correctly there.

### Notes

- **A lease authorizes nothing.** No write path consults one; a leased claim is
  writable by anyone, including a session holding no lease. If a lease could
  block a write, a dead agent's forgotten lease would strand the ledger until a
  human intervened — expiry exists so nothing needs rescuing. Because that
  invariant is negative (and so rots silently),
  `test/architecture/leases-are-advisory.test.ts` fails the build if any module
  but `frame/leases.ts` touches the table, and its patterns were verified against
  a simulated consultation.
- **Do not design around a lease keeping someone out.** It will not.
- Leases carry the same RLS contract as every other problem-scoped table
  (`drizzle/0047_leases_rls.sql`). Coordination data still names which tenant is
  working on what.
- **Still open, and unrelated to concurrency:** `trustScore` awaits the operator's
  weighting policy (decision D5), and D4 (gate ordering) is undecided. See
  [docs/history/multi-agent-readiness-plan.md](./docs/history/multi-agent-readiness-plan.md).

## [9.0.0] — 2026-08-15

### BREAKING

- **The agent assertion counters and `trustScore` are no longer writable.**
  `POST`/`PATCH /agents` now refuse `trustScore`, `totalAssertions`,
  `confirmedAssertions`, `refutedAssertions` and `disputedAssertions` with `422`.
  They were writable inputs that **nothing in the codebase ever computed** —
  outside the schema their only occurrence was the optional input validator — so
  any value they held was whatever someone last typed. Migration:
  [docs/guides/multi-agent.md](./docs/guides/multi-agent.md#an-agents-record-is-derived-not-declared).
- **`trustScore` now reads `null`, always.** A count is a computation; a score is
  a *policy* (how much does a refutation weigh against a confirmation?). That is
  an operator decision, and inventing a weighting here would re-create the exact
  defect this release removes — an asserted number dressed as a derived one. It
  is reported absent, with the reason, per "gaps are surfaced, not hidden". **The
  four counters it would be built from are complete and correct today.**

### Added

- **The four assertion counters are derived on read** from the agent's own
  claims: `totalAssertions` (authored), `confirmedAssertions` (`VRF`/`DRV` — the
  pair the Verification Law already gates), `refutedAssertions` (`RFT`),
  `disputedAssertions` (quarantined by an unresolved contradiction, ADR-0014).
  They are states, not running totals: resolving a conflict lowers
  `disputedAssertions`, and refuting a verified claim moves it between counters.
  One grouped query per page — the list and item views agree.
- **`frame_sessions.revalidatedAt`** — a per-session revalidation watermark,
  advanced only by that session's own sweep, and returned on the session.

### Fixed

- **One session's sweep emptied every other session's review queue.** The sweep
  cleared `dirty`/`dirtiedAt` across the whole problem, and the slate's bounded
  review queue reads that flag — so agent A sweeping silently removed claims from
  agent B's queue, and nothing told B. Safety survived (B's dispositions stayed
  `unreviewed`, and the use gate still refused premise use), but ADR-0013's
  promise degraded from "every claim dirtied since **your** last revalidation" to
  "since **anyone's**". The queue is now session-relative: `critical ∪
  quarantined ∪ (dirtiedAt >= my watermark)`.
- **`claims.dirtiedAt` is no longer nulled by a sweep.** It is "when the claim
  last changed" — the monotonic marker every session compares its watermark
  against. Clearing it erased the evidence other sessions needed.
  `claims.dirty` keeps its existing meaning ("unsettled since the problem's last
  sweep"), so no reader outside the slate had to change.

### Notes

- **Decision D1 resolved: a watermark, not per-session dirty rows.** Rows cost
  O(sessions × claims) to store what one timestamp comparison already answers.
- **The watermark is placed one millisecond past the newest change the sweep
  revalidated**, and the comparison is `>=`. Millisecond resolution makes a
  same-instant change ambiguous, and the two errors are not symmetric:
  re-showing a revalidated claim costs a look, hiding a changed one is the bug.
- **A session's queue is the changes since it opened.** A claim changed before
  the session started is not queued for it. Deliberate, and safe because the
  queue is a priority hint — the premise gate is the safety property.
- **Upgrade note:** sessions predating this release have a null watermark and
  fall back to `startedAt`, so a long-running session's first slate may list more
  claims than before. That is the over-report direction, and it settles on that
  session's first sweep.
- **Still open:** S7 (claim leases) and S8 (agent-facing event feed). See
  [docs/history/multi-agent-readiness-plan.md](./docs/history/multi-agent-readiness-plan.md).

## [8.0.0] — 2026-08-14

### BREAKING

- **A premise-bearing write must declare its acting session.** `POST`/`PATCH
  /justification-sets`, and `POST`/`PATCH /claim-relationships` with
  `type: depends_on`, now require `frameSessionId` **and** require every premise
  to be `accepted` in that session. Omitting it is `422` with
  `violations[].rule: "session-required"` and `remediation.action: "dispose_claim"`.
  Previously `enforceDispositionGate` returned early on a null session, so
  omitting one optional field skipped "use forces disposition" entirely — with N
  agents on one ledger, one agent doing that lifted the guarantee for all of
  them. `contradicts` / `implies` / `supports` stay ungated (gating `contradicts`
  would make quarantine inescapable — ADR-0017).
  Migration: [docs/guides/multi-agent.md](./docs/guides/multi-agent.md#premise-bearing-writes-the-acting-session).
- **`frameSessionId` is persisted, not consumed.** It was accepted for gating
  then dropped, so the ledger could not say which session had leaned on what. It
  is now a column on `justification_sets` and `claim_relationships` and appears
  in both read schemas (optional: null on `contradicts` and on pre-8.0.0 rows).
- **`Remediation.dispose_claim.frameSessionId` is now optional.** Its absence is
  the instruction: the write named no session, so declare one and dispose the
  claims there. No new remediation action was added — an agent already branching
  on `dispose_claim` needs no new branch.

### Fixed

- **Two concurrent writes could jointly break an invariant neither breaks alone.**
  The FRAME gates read-then-write, and while every request already runs in one
  transaction, nothing made same-problem writes mutually exclusive. Two
  justification sets — `A ← B` and `B ← A` — submitted concurrently both returned
  `201` and left a cycle the ledger refuses from any single writer. **Reproduced
  against real Postgres before the fix.** A gated write now takes
  `SELECT id FROM problems WHERE id = $1 FOR UPDATE` **before** the gate reads,
  so the second writer waits and is then refused on the merits
  (`justification-acyclic`, `law: C5`). Writes to *different* problems still run
  concurrently — the serialization domain is the problem, because that is where
  the invariants live.
- **Postgres serialization failures were 500s.** `40001` (serialization_failure)
  and `40P01` (deadlock_detected) now map to `version_conflict` — `retryable:
  true`, remediation `reread_retry` — so an agent is told to re-read and retry
  instead of being told the server broke.

### Notes

- **Chose a per-problem row lock over `SERIALIZABLE` isolation**, departing from
  the plan's wording. Serializable aborts the loser (40001) and pushes a retry
  loop onto every caller; the lock makes the loser wait and then receive a
  refusal that names the actual problem. An epistemic ledger should refuse for a
  reason it can state. Recorded in
  [ADR-0021 §2](./docs/adr/0021-gate-serialization-and-mandatory-session.md).
- **Migration is additive and nullable, with no backfill and no tightening.** The
  plan called for add → backfill → `NOT NULL`; the tightening was dropped
  deliberately, because a `NOT NULL` would require inventing a session for every
  pre-8.0.0 row — fabricating provenance is the failure this system exists to
  prevent. The requirement lives in the gate (all new writes), not the constraint
  (all rows, including history).
- **Known cost, not fixed here:** the premise gate still runs before the
  structural DAG check, so a session-less write that would *also* close a cycle
  reports `session-required` first and the cycle only after a retry. Reordering
  so terminal refusals outrank remediable ones is a separate decision
  ([ADR-0021 §4](./docs/adr/0021-gate-serialization-and-mandatory-session.md)).
- **Not fixed, still open:** per-session `dirty` (S5) — a sweep still clears
  revalidation state problem-wide, so one session's sweep shrinks another's
  review queue. See [docs/history/multi-agent-readiness-plan.md](./docs/history/multi-agent-readiness-plan.md).

## [7.5.0] — 2026-08-14

### Added

- **Conditional writes on every versioned resource — the row's `version` IS its
  `ETag`.** `GET`, `POST` and every successful write now return
  `ETag: "<version>"`; `PATCH` and `DELETE` accept `If-Match` and apply only
  while the row is still at that version. Stale → `409 version_conflict`
  (`retryable`, remediation `reread_retry`); malformed → `412
  precondition_failed`. **Omitting the header is unchanged behaviour** — an
  unconditional write, exactly as before. `POST /questions/{id}/resolve` takes
  the same contract. OpenAPI declares the parameter, the response header, and
  both refusal codes; `ClaimAuditLog` carries no `version` and so advertises no
  `If-Match` it could not honour. ([ADR-0020](./docs/adr/0020-optimistic-concurrency-contract.md),
  usage: [docs/guides/multi-agent.md](./docs/guides/multi-agent.md#conditional-writes-if-match--etag))

### Fixed

- **The optimistic-concurrency helpers were dead code, and the CRUD surface
  could not fail on concurrency.** `readIfMatch` / `ensureMatch` / `writeETag`
  had full unit coverage and **zero call sites**. The generic `PATCH` bumped
  `version` unconditionally, so two agents patching one row got two `200`s and
  one lost write — with the version still incrementing, so the audit trail
  looked intact. The helpers are now wired into create/get/update/delete;
  `concurrency.ts` coverage is 100 %.
- **A malformed `If-Match` bypassed the check on `POST /questions/{id}/resolve`.**
  The handler parsed the header itself and guarded on
  `Number.isInteger(Number(raw))` — `Number("not-an-etag")` is `NaN`, the guard
  was `false`, and the write proceeded unchecked. A caller that believed it was
  writing conditionally was writing unconditionally. That parser is deleted; the
  route uses the shared helper, and
  `test/architecture/occ-single-implementation.test.ts` fails the build if any
  source file outside `concurrency.ts` reads `If-Match`, hand-rolls the ETag
  grammar, or writes the `ETag` header directly.
- **`DELETE` is now guarded too.** A lost delete is at least as destructive as a
  lost update. The delete path reads the row whenever tenancy *or* a supplied
  `If-Match` requires it, rather than for tenancy alone.

### Notes

- **Not fixed, and deliberately out of scope:** the read-then-write races inside
  the FRAME gates themselves. Two concurrent justification-set writes can each be
  acyclic alone and jointly form a cycle — they touch different rows, so no ETag
  is stale and both succeed. Row-level OCC cannot see that. Serializable gate
  transactions are step S3 of
  [docs/history/multi-agent-readiness-plan.md](./docs/history/multi-agent-readiness-plan.md).
- **No schema change, no migration.** Callers that never sent `If-Match` are
  unaffected. The one behaviour change is that a *malformed* header now fails
  loudly instead of being ignored.

## [7.4.1] — 2026-08-14

### Fixed

- **A demo session no longer tries to clone user accounts.** `users` carries
  `tenant_id` (it names the personal tenant, ADR-0018) and so was swept into
  the workspace clone — but email is globally unique, so cloning any template
  whose owner had registered failed the whole session with a 500. Found live
  on the first real template. Identity is not workspace content; `users` joins
  the clone exclusion list, pinned by a regression test that clones a
  registered owner's tenant and re-logs-in afterwards.
- **Composite foreign keys no longer destroy their natural-key half.**
  `proposed_trials(problem_id, direction_id) → directions(problem_id,
  direction_id)` targets a within-problem LABEL (`D-1`), not a row id, so the
  remapper nulled a NOT NULL column and aborted the clone. A column is now
  remappable only when its FK target column is named `id`; the pair still
  resolves because the identity half is remapped and directions travel with
  their labels intact. Also found live, on the first template with a trial.

## [7.4.0] — 2026-08-14

### Added ([ADR-0019](./docs/adr/0019-guided-demo-sessions.md))

- **Ephemeral demo sessions** — `POST /demo/sessions` (anonymous, `DEMO_MODE`
  only) clones a seeded template tenant into a fresh, isolated, **expiring**
  `demo-*` tenant and returns a short-lived key. A guided demo can therefore
  let visitors WRITE, which is the only way to *show* rather than assert that
  the FRAME laws refuse illegal moves. Gated in depth: absent `DEMO_MODE` the
  route answers 404; a template must be configured (422 otherwise); live
  sessions are capped (429, with `activeSessions` reported) and IP
  rate-limited. `POST /admin/demo/purge` reclaims expired sessions (ops only).
- **Tenant workspace cloning** (`src/domain/tenant-clone.ts`) — FK-safe
  parent-first ordering with a second pass for self-edges, and identity
  remapping driven by DECLARED foreign keys (plus array references from the
  entity registry) rather than value sniffing, so prose containing an id
  survives byte-identical and no copied row can point back at the template.
  Infrastructure rows are excluded by name: event history, integration
  configs, and recovery policies are not workspace content.
- New event `DemoSessionStarted`; four documented `DEMO_*` env vars. No
  migration — a demo session is an ordinary tenant.

## [7.3.1] — 2026-08-14

### Fixed

- **CORS preflight now admits PUT/PATCH/DELETE.** The registration used
  @fastify/cors defaults (`GET,HEAD,POST`), so every browser-origin write
  beyond POST — Settings saves (`PUT /tenant/model-configs/{service}`),
  claim PATCHes — failed preflight while non-browser clients worked.
  Field report: the Settings page in a cross-origin deployment.

## [7.3.0] — 2026-08-14

### Added ([ADR-0018](./docs/adr/0018-self-service-identity.md))

- **Self-service identity**: `POST /auth/register` (user + personal tenant +
  auto-login token; scrypt hashes only; duplicate email 409),
  `POST /auth/login` (unknown-email and wrong-password answer identically),
  `GET /auth/me`. Tokens are the standard local bearer the middleware already
  verifies — the data plane accepts them immediately.
- **Tenant self-service settings** (`/tenant/*`, bearer-only BY ENFORCEMENT —
  an api-key principal gets 401, pinned by test): `GET/PUT
  /tenant/model-configs[/{service}]` (same secret discipline as the ops twin)
  and `GET/POST /tenant/api-keys` + `POST /tenant/api-keys/{keyId}/revoke`
  (raw key shown exactly once at mint).
- Migration `0043` (`users`; GLOBAL rows — RLS exemption recorded with
  rationale in the architecture guard). Events: `UserRegistered`,
  `TenantModelConfigChanged`.

## [7.2.1] — 2026-08-14

### Fixed

- **The command pipeline now honors the POLICIES scheme registry** — it
  hardcoded `authenticate(req, ["bearerAuth"])`, so `POST /studios`,
  `POST /studios/{id}/sessions`, `POST /questions` and
  `POST /questions/{id}/resolve` refused the tenant `x-api-key` that the
  policy registry (and the rest of the tenant realm) grants. The F2 fix had
  reached `routePreamble` but never the generated pipeline. Field report:
  frame-front integration testing, relayed via frame-sdk.
- **Six stale bearer-only `security` declarations dropped** (the four command
  ops above plus `GET /problems/{problemId}/claims` and
  `…/studios`) — they now inherit the root security (bearer + api-key),
  matching enforcement. `/admin/*` stays bearer-only: API keys must not drive
  tenant administration, and a guard test now pins BOTH directions.
- Not reproduced (recorded for the field report): `GET /claims?limit=500`
  returning an empty 200 — at 7.2.x an over-limit is a 422 naming `/limit`
  on both the generic and problem-scoped lists; the silent-clamp era was
  fixed by an earlier field report (see `listQuerySchema`).

## [7.2.0] — 2026-08-14

### Added

- **Per-tenant citation-source config** — the tenant model-config surface
  (`PUT /admin/tenants/{id}/model-configs/{service}`) now accepts `doc_ray`
  and `scrapper` alongside the reasoning services. An enabled tenant row wins
  over the process-wide env hooks in BOTH resolution paths (quotation resolve
  and the sweep's Phase B recheck): `doc_ray.endpointUrl` maps to the managed
  MCP surface with `env[apiKeyEnvVar]` as its Bearer token (the per-tenant
  `DOC_RAY_MCP_*` pair); `scrapper.endpointUrl` maps to the REST base, and a
  configured `apiKeyEnvVar` now travels on `authHeaderName` (default
  `authorization` as a Bearer) — scrapper auth config is honored, never
  silently ignored. Secret discipline unchanged: the API stores the env var
  NAME, never the secret. Disabled rows fall back to env; deployments with no
  tenant rows behave exactly as before. Migration `0042` widens the service
  check constraint. The GraphQL self-host hook (`DOC_RAY_URL`) stays env-only.

## [7.1.0] — 2026-08-14

### Added

- **Agent operating skill** —
  [`.claude/skills/frame-problem-solving/SKILL.md`](./.claude/skills/frame-problem-solving/SKILL.md).
  A working guide for an AI agent driving a FRAME session over the API: the
  session loop (open → slate → dispose the review queue → work → sweep → close),
  the four-write canonical path to a proved claim, justification sets and the
  implicit `depends_on` form, contradiction handling with scope-repair-first
  resolution, the complete refusal table (`law` → `violations[].rule` →
  `remediation.action` → the move that clears it), and the hard rules the ledger
  enforces — agent confidence is not evidence, no claim without a falsifier,
  cited ≠ verified, a widened restatement is a new claim, demotion is normal.

  Its organising idea is that the discipline does not have to be memorised: the
  ADR-0015/0016/0017 envelope makes every refusal self-describing, so the skill
  teaches an agent to *dispatch on `remediation.action` and never parse
  `detail`* rather than to recite the method.

- **Skill drift guard** (`test/architecture/skill-frame-drift.test.ts`). The
  skill may name only identifiers the server actually emits — laws, rule ids,
  remediation actions, `ER:*` classes, CRUD resources, workflow routes and
  schema enum values are each checked against the code. A skill naming a rule
  the code no longer emits fails silently in the worst way: it teaches an agent
  to wait for a branch that never arrives. Verified in both directions — an
  injected fictional law, rule and action each fail the guard.

  The action check deliberately validates **every** snake_case token rather than
  a prefix allowlist, because the identifier most likely to be wrongly
  documented is `supply_certificate` — an action ADR-0016 explicitly did not
  ship, since no gate emits it.

### Documentation

- README gains an "Operating a session as an AI agent" section, pointing MCP
  hosts at the `@problem-studio/mcp` server (frame-sdk monorepo) and HTTP
  callers at the API directly; the backend itself is additionally an MCP
  *client* of doc-ray for citation resolution (ADR-0005).

## [7.0.2] — 2026-08-14

### Fixed

- **`ClaimUpdate` now declares the lifecycle-audit control fields**
  (`changedByAgentId`, optional `changeReason`). The PATCH handler peels them
  off before strict validation and REQUIRES `changedByAgentId` for any state
  transition ("provenance is never inferred") — yet the published schema
  omitted them, making a legal transition unwritable for spec-faithful typed
  consumers (the frame-sdk typechecker refused the field). Injected for every
  lifecycle-audited entity; write-only (never on Create or read schemas).

## [7.0.1] — 2026-08-14

### Fixed

- **Transient `frameSessionId` no longer appears in read schemas**
  (`ClaimRelationship`, `JustificationSet`). The field is stripped before
  storage (ADR-0013/0017), so a GET can never return it — yet both read
  schemas advertised it (`JustificationSet` since 4.7.0). Generic fix:
  `EntityDef.transientFields` excludes write-only gate parameters from the
  read schema. Caught by the frame-sdk 7.0.0 sync acceptance pins.

## [7.0.0] — 2026-08-14

**BREAKING (strictness flip).** The premise gates now cover every path by which
a claim becomes a premise
([ADR-0017](./docs/adr/0017-premise-gate-completeness.md)). No new error class,
no new remediation — the existing rules simply reach the writes that were
stepping around them.

### Fixed — two bypasses, both confirmed empirically before any code changed

- **Quarantine was liftable by omitting an optional field.** `enforceUseGate`
  opened with `if (frameSessionId == null) return;` and the quarantine check sat
  *after* that return, so a justification-set write that declared no session
  could freely use a claim quarantined by an unresolved contradiction. ADR-0014
  makes a quarantined claim "unusable as premises until resolved" — a statement
  about the claim, not about the session. The gate is now split: quarantine is
  **unconditional**, disposition stays **session-relative** (ADR-0013's contract
  is unchanged — a session-less write is still ungated for disposition).
- **`depends_on` was the same act through an ungated endpoint.** ADR-0012 makes
  a `depends_on` relationship an *implicit justification set* with exactly the
  semantics of an explicit one (`setsByClaim` in `src/domain/sweep.ts`), yet the
  premise gates only ran on `/justification-sets`. Building on a quarantined or
  unreviewed claim via `/claim-relationships` was unrestricted. Both gates now
  run on `depends_on` writes, on create **and** update — including a PATCH that
  turns another edge type into `depends_on` or repoints an existing one.

A gate a caller can step around by omitting an optional field, or by choosing a
different endpoint for the same act, is not an enforced invariant.

### Added

- `ClaimRelationship.frameSessionId` — **transient**, optional, never stored
  (stripped after the gate, mirroring the ADR-0013 pattern on justification
  sets). Declaring it opts a `depends_on` write into the session-relative
  disposition check. Quarantine needs no declaration.

### Changed — BREAKING

| write | before | after | remediation |
|---|---|---|---|
| justification set with a quarantined member, **no** `frameSessionId` | `201` | `422` | `resolve_conflict` |
| `depends_on` edge onto a quarantined claim | `201` | `422` | `resolve_conflict` |
| `depends_on` edge onto an unreviewed claim, **with** `frameSessionId` | `201` | `422` | `dispose_claim` |

**Migration.** No stored row is invalidated and there is no data migration —
only new writes are constrained. Both refusals are self-describing under
ADR-0016: perform the named remediation and replay the write. For
`resolve_conflict`, resolve the `contradicts` edge (`POST
/claim-relationships/{id}/resolve-conflict`, scope repair first); the quarantine
lifts and the identical write then succeeds, which is pinned by a regression
test that performs exactly that cycle. Callers who want the previous ungated
behaviour for **disposition** may still omit `frameSessionId`. There is no
opt-out for quarantine — that is the point of the change.

### Unchanged, deliberately

`implies`, `supports`, `contradicts`, `specializes` and `refines` carry no
justification and stay ungated. `contradicts` is load-bearing: recording a
contradiction is how a quarantine gets *resolved*, so gating it would make
quarantine inescapable and deadlock the ledger on its own safety rule.

### Note on the audit finding this closes

The original audit finding (F7) claimed these gates were *unimplemented*. That
was wrong — both shipped in ADR-0013/0014 and were wired to remediations in
ADR-0016; the audit's grep had missed them. The real defect was narrower and
more serious: the gates existed but were trivially avoidable.

## [6.0.0] — 2026-08-14

**BREAKING.** The remediation vocabulary becomes epistemic
([ADR-0016](./docs/adr/0016-epistemic-remediation-vocabulary.md)), completing the
error-envelope audit that ADR-0015 began. ADR-0015 filled the envelope's machine
fields; this fixes the last finding it deferred — that every FRAME law violation
told the agent `correct_field`, an instruction none of them can be satisfied by.
An SDK remediation engine following the documented contract would correct the
field, resubmit, and receive the identical rejection, forever.

No error class changed status. Every refusal below is still `422 ER:VAL`, and
404s are still `404 ER:NFD`. **The break is in the instruction, not the taxonomy.**

### Added

- **Six epistemic remediation actions**, each carrying the object to act on:
  `add_evidence {claimId, acceptableEvidenceTypes[]}`,
  `record_verification {claimId}`,
  `dispose_claim {claimIds[], frameSessionId, disposition}`,
  `resolve_conflict {claimIds[]}`,
  `raise_strength {claimId, minStrength}`,
  `supersede_instead {claimId}`.
  The two halves of the C2 Verification Law are reported **in order** — a claim
  with no evidence gets `add_evidence`, and once evidence exists it gets
  `record_verification` — so following the instructions reaches `VRF`
  deterministically in two steps.
- `REMEDIATION_ACTIONS`, the exported runtime constant that is now the single
  source for both the `Remediation` union and the published OpenAPI enum. The
  5.1.0 enum was derived from `ERROR_REGISTRY`, which knows only the twelve
  per-class *defaults*; it would have omitted all six epistemic actions and made
  a spec-validating consumer reject a valid envelope.
- `Errors.routeNotFound({method, path})` for a path that matches no route.

### Changed — BREAKING

| old shape | new shape | migration |
|---|---|---|
| `remediation.action` ∈ 12 values | ∈ 18 values | An exhaustive `switch` must handle the six new actions or add a default branch. Non-exhaustive consumers are unaffected. |
| `{"action":"create_or_fix_id"}` | `{"action":"create_or_fix_id","resource":"FrameSession","id":"fs:missing"}` | Additive on the wire; widen a closed schema for this member. |
| FRAME refusals carried `action:"correct_field"` | the epistemic action for that law | **The behavioural break.** An engine that auto-retried on `correct_field` stops looping. One that handles *only* `correct_field` must add the new branches or those refusals fall through as unhandled. |
| `"detail": "Claim not found"` | `"detail": "Claim 'claim:abc' not found"` | Re-pin any assertion matching 404 `detail` strings. Matching `code`/`remediation` is unaffected. |
| unrouted 404: `"detail":"GET /x"`, remediation `create_or_fix_id` | `"detail":"GET /x not found"`, remediation `abandon` | Re-pin. There is no resource to create for an unrouted path, so naming one was a wrong instruction. |

**SDK guidance** ([frame-sdk-spec §5.2](./docs/architecture/frame-sdk-spec.md)): only
`add_evidence`, `record_verification` and `dispose_claim` are candidates for the
bounded auto-remediation loop. `resolve_conflict`, `raise_strength` and
`supersede_instead` are **terminal for the engine** and must be surfaced to the
caller — auto-resolving a contradiction or minting a superseding claim would be
the SDK fabricating epistemic content, which is what the Verification Law exists
to prevent.

### Fixed

- **404s now say which id was not found.** Twelve CRUD sites raised
  `${entity.name} not found` with no id, no JSON Pointer and no violations,
  while `create_or_fix_id` — alone among the field-carrying remediations —
  carried nothing at all. On a route addressing several resources (problem +
  session + claim) an agent could not tell which one was wrong, making "create
  it or correct the path id" unactionable. Every 404 now carries
  `violations[0].path`/`value`, `expected` (the resource), and a remediation
  naming both. `within` preserves the enclosing scope for a nested resource
  (`ApiKey 'k1' not found for Tenant 't1'`).
- `Errors.notFound` takes a **structured input, required by the type checker**,
  so a new 404 cannot regress to the anonymous form — the same
  compiler-as-guard approach ADR-0015 used for `violations[].rule`. All 57 call
  sites were converted.

### Not shipped, deliberately

`supply_certificate`, `read_citation` and `narrow_scope` were in the plan and
are **absent**: no gate emits them. Uncertified negatives and unread citations
are *reported* by the sweep, never refused, and no scope-widening gate exists.
Publishing an action the server never emits would advertise a capability that
does not exist — the defect this codebase calls an ungated layer.

## [5.1.0] — 2026-08-14

Agent-navigability of the error envelope ([ADR-0015](./docs/adr/0015-agent-navigable-error-envelope.md)),
from an audit of all 14 error classes and all 156 throw sites. The envelope's
*shape* was already good; its machine fields were empty, and three of its
instructions were wrong. No error class changed status.

### Added

- **`law` is populated on every FRAME gate**, from a published vocabulary
  (frame-vocabulary §12): `C2` (Verification Law), `C5` (acyclic claim DAG),
  `ADR-0003:claim-transition-matrix`, `ADR-0011:falsifier-admission`,
  `VISION:methodic-doubt`, … The field has been documented since ADR-0001 and
  was populated at exactly **one** site (`reference-policy:STRICT`); every other
  gate named its law in English inside `detail` — the one field §12 forbids an
  agent from parsing for control flow.
- **`violations[].allowed[]`** — the legal target values for a closed-set rule.
  An **empty array means terminal**. The claim transition matrix now hands an
  agent its next legal states as data (`["VRF","RFT"]`) instead of requiring a
  second call to `GET /frame/vocabulary`. Declared in the published
  `ProblemDetails` schema, whose violation items are `additionalProperties:
  false` — shipping the field without the schema update would have failed closed
  on every spec-validating consumer.
- **`violations[].rule` is a stable identifier**, enforced by the type checker:
  `validationErrorFromRules` now *requires* a `rule`, so a new gate cannot be
  added without naming the constraint it enforces. The placeholder
  `"domain-rule"` — previously returned by every domain gate in the system — is
  gone.
- `remediation.action` publishes an `enum` in the OpenAPI schema, derived from
  `ERROR_REGISTRY` so the advertised vocabulary cannot drift from what the
  server can emit.
- **Doc-drift guard now checks documented HTTP status codes** against
  `ERROR_REGISTRY` (`npm run check:docs`). The port guard had no status-code
  equivalent, which is how the 501/503 drift below survived.

### Fixed

- **Upstream failures were reported as our own faults.** Bare `throw new Error`
  in `src/infrastructure/**` (Fuseki ×3, arXiv, PubMed, the canonical extractor,
  the OWL reasoner, and both circuit breakers) fell through to the terminal
  `internal_error` branch: `ER:INT`/500/`escalate`/**not** retryable. An agent
  was told to stop and page a human over a retryable dependency blip. These now
  raise `ExternalServiceError` → `ER:EXT`/502/`backoff_retry`/retryable.
- **Upstream response bodies leaked into `detail`.** The thrown messages
  interpolated `await res.text()`, which became the envelope's `detail` and was
  returned to the caller — forwarding another system's payload to our client.
  The body is retained on `ExternalServiceError.upstreamBody` for server-side
  logging only. This affected the canonical-extractor path too, which classified
  correctly but still forwarded the body.
- **Oversized input to an external service returned 500.** A statement over
  `maxStatementChars` or an axiom set over `maxAxioms` is the *caller's* mistake:
  now `ER:VAL`/422 via `ExternalInputRejectedError`. An explicitly requested
  local fallback still engages — only the no-fallback path changed class.
- **A cycle rejection told the agent to `correct_field`.** There is no offending
  value to correct: the edge cannot exist. `claim-dag-acyclic`,
  `justification-acyclic`, `evidence-void-terminal`, `self-merge` and
  `conflict-already-resolved` now return `abandon`.
- **An unconfigured capability told the agent to `abandon`.** With `FUSEKI_URL`
  unset the SPARQL/sync/SHACL routes return `ER:NIMP` with remediation
  `escalate` — an operator action enables them; `abandon` means "this will never
  work" and was simply a wrong instruction. `Errors.notImplemented` takes an
  optional remediation; the default remains `abandon`.
- **`legal_transition.allowed[]` shipped prose** at three of seven sites
  (`"issue a new key"`, `"keep >= 1 admin membership"`), breaking
  `allowed.includes(target)` for every consumer of the envelope's only
  machine-readable next-move field. It now carries state tokens only, with the
  guidance moved to `detail`; a static scan of every call site guards it.
- **Every Zod 422 shipped a JSON dump as `detail`** — `ZodError.message` is the
  pretty-printed issue array, so the machine payload rode twice (unreadable in
  `detail`, structured in `violations`) on the API's most frequent error class.
  `detail` is now a one-line summary naming the failing paths.
- **Two 404 conditions returned 500**: a missing problem in `importBundle` and in
  `exportFrameArchive` raised a bare `Error`.
- **501/503 documentation drift**: `.env.example` and
  `docs/product/product-features-and-tiering.md` both promised 503 for an unconfigured
  triple store while the code returned 501.

### Changed

- ADR-0003's 422/`ER:VAL` for a refused claim transition is **preserved**.
  Moving it to 409/`ER:STATE` — which the `legal_transition` remediation was
  designed for — would contradict an accepted ADR and break pinned consumers, so
  the legal targets ride in `violations[].allowed` inside the existing contract
  instead. The rule adopted: *fill the envelope, do not renumber it.*
- Consumers matching the exact `detail` string of a Zod failure, an
  infrastructure failure, or the two reclassified 404s must re-pin. Consumers
  following the documented contract (branch on `code`, act on
  `remediation.action`, retry iff `retryable`) are unaffected — except that
  `ER:VAL` and `ER:NIMP` now each carry two possible actions, so an engine must
  dispatch on `remediation.action` rather than on `code` alone
  ([frame-sdk-spec §5.2](./docs/architecture/frame-sdk-spec.md)).

### Known residual

- `ER:VER` is `retryable: true` with remediation `reread_retry`, which requires
  the request to change; under frame-vocabulary's definition of `retryable`
  ("may the *same* request succeed later unchanged") these disagree. Both are
  documented in ADR-0001 and acted on by consumers, so the (status, retryable,
  remediation) triple of all 14 classes is now **pinned by a test** rather than
  changed. Resolving it is a contract change for a superseding ADR.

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

Best-practices remediation ([BEST_PRACTICES_ALIGNMENT.md](./docs/audits/BEST_PRACTICES_ALIGNMENT.md)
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

Closes the five findings of [SURFACE_GAP_AUDIT.md](./docs/audits/SURFACE_GAP_AUDIT.md)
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
