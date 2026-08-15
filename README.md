---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-04"
---

# Problem Studio Backend Specification

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](./DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

## Start here

| If you want | Read |
|---|---|
| Why this project exists | [PURPOSE.md](./PURPOSE.md) |
| What the system must become — **governing**, not aspirational | [FRAME-VISION.md](./FRAME-VISION.md) |
| How to build here: process, standards, enforcement | [CLAUDE.md](./CLAUDE.md) |
| Every ADR, guide and plan | [docs/README.md](./docs/README.md) |
| What changed, and why | [CHANGELOG.md](./CHANGELOG.md) |
| Epistemic commitments binding all of the above | [DISCLAIMER.md](./DISCLAIMER.md) |

Read [FRAME-VISION.md](./FRAME-VISION.md) before changing any derivation, read model,
or write gate — it decides the questions the rest defer to.

> This project is fully maintained by the operator. `src/generated/db/schema.ts`
> is the source of truth for the domain model (the `frame_core` schema); its FRAME
> convergence target is `static/refs/schemas/frame-schema.ts`. See
> [docs/frame-adoption-plan.md](./docs/frame-adoption-plan.md) for the model and
> [docs/frame-core-reconciliation.md](./docs/frame-core-reconciliation.md) for history.
> The `src/generated` path name is historical; ownership remains with the operator.

## Architecture decision records

- [ADR-0001: Agent-Actionable Error Envelope](./docs/adr/0001-agent-actionable-error-envelope.md)
  defines the `ER:*` error envelope contract for agent-repairable write failures.
- [ADR-0002: Operator-Owned Codebase and Historical `src/generated` Namespace](./docs/adr/0002-operator-owned-codebase.md)
  codifies the fully operator-owned codebase and schema authority decision.
- [ADR-0015: Agent-Navigable Error Envelope](./docs/adr/0015-agent-navigable-error-envelope.md)
  refines ADR-0001's machine fields so an agent can navigate the API from its
  errors alone. The full contract lives in
  [frame-vocabulary §12](./static/refs/human-readable/frame-vocabulary.md).
- [ADR-0016: Epistemic Remediation Vocabulary](./docs/adr/0016-epistemic-remediation-vocabulary.md)
  makes the remediation an epistemic move rather than a field edit where no field
  edit can satisfy the law.
- [ADR-0017: Premise Gate Completeness](./docs/adr/0017-premise-gate-completeness.md)
  closes the two ways a caller could lean on a claim the ledger says it may not:
  quarantine is now unconditional, and `depends_on` writes pass the same premise
  gates as justification sets.
- [ADR-0020: Optimistic Concurrency — the Row Version IS the ETag](./docs/adr/0020-optimistic-concurrency-contract.md)
  makes every `PATCH`/`DELETE` conditionally writable via `If-Match`, and pins the
  If-Match grammar to a single implementation. Usage:
  [docs/optimistic-concurrency.md](./docs/optimistic-concurrency.md).
- [ADR-0021: Gate Serialization and the Mandatory Acting Session](./docs/adr/0021-gate-serialization-and-mandatory-session.md)
  (**breaking, 8.0.0**) locks the problem before a FRAME gate reads it, so two
  concurrent writes can no longer jointly break an invariant neither breaks
  alone; and makes the acting session **required and recorded** on
  premise-bearing writes, closing the "omit one optional field and the rule
  stops applying" hole. Usage: [docs/premise-sessions.md](./docs/premise-sessions.md).
- [ADR-0022: Per-Session Revalidation and Derived Agent Trust](./docs/adr/0022-per-session-revalidation-and-derived-trust.md)
  (**breaking, 9.0.0**) gives each session its own revalidation watermark, so one
  agent's sweep no longer empties another's review queue; and derives the agent
  assertion counters from the claims instead of accepting them as input.
  `trustScore` is reported absent rather than invented — a score needs a policy.
  Usage: [docs/session-review-queue.md](./docs/session-review-queue.md) ·
  [docs/derived-agent-trust.md](./docs/derived-agent-trust.md).
- [ADR-0023: Advisory Work Leases and the Session Feed](./docs/adr/0023-advisory-leases-and-session-feed.md)
  (9.1.0) lets a session announce what it is working on so two agents do not
  duplicate an expensive search, and adds a session-scoped pull feed over the
  existing outbox so an agent learns when a premise it accepted moved. A lease
  **authorizes nothing** — an architecture test fails the build if any write path
  ever consults one. Usage: [docs/coordinating-agents.md](./docs/coordinating-agents.md).

- [ADR-0024: The Law Registry and Enforcement Telemetry](./docs/adr/0024-law-registry-and-enforcement-telemetry.md)
  (9.2.0) makes the fifteen enforced laws **data** rather than behaviour scattered
  across thirteen gate functions. `GET /frame/laws` serves each law's title,
  source, and the `violations[].rule` values it emits, so an agent that receives
  `law: "VISION:methodic-doubt"` in a refusal can resolve it — and publishes the
  coverage gap (15 laws, **0 detectors, 0 database backstops**) rather than
  implying a completeness the system does not have. `frame_law_refusals_total`
  and `frame_gated_writes_total` make enforcement countable: previously a 422 said
  something was refused and never which law fired.

- [ADR-0026: Audit Completeness and the Conformance Derivation](./docs/adr/0026-audit-completeness-and-conformance-derivation.md)
  (9.3.0) closes the hole where the **sweep changed a claim's epistemic state and
  wrote nothing to the audit log** — the trail was complete for every change an
  agent made and empty for every change the system made to itself. A system actor
  is now a distinct column, never a sentinel agent, so a derived demotion can
  never be mistaken for an authored one. `claims.writePath` is stamped by a
  database trigger, so a row that did not come through this API says so and
  cannot claim otherwise. And `deriveConformance` finally reads the ledger
  **back**: given what is stored, does the record still support it? It shares the
  write gates' own predicates, because a detector that disagrees with its gate is
  worse than no detector.

- [ADR-0027: The Reconciliation Run and the System-State Read Model](./docs/adr/0027-reconciliation-and-system-state.md)
  (9.4.0) gives the detector a way to **run**. `POST /problems/{id}/reconcile`
  records every divergence as a persisted finding and — only when the operator
  has enabled it — demotes an unsupported claim to `OPN` (never `RFT`:
  unsupported is not false) or quarantines one whose *support* is inadmissible.
  Asking to enforce when the server has not enabled it is **refused**, never
  quietly downgraded. `GET /system/state` answers "is this deployment healthy?"
  in one call, and publishes **which laws are not checked at all** beside the
  counts — so zero findings is never mistaken for a clean ledger.

- [ADR-0028: The Three-Way Parity Guard and the Adversarial Bypass Suite](./docs/adr/0028-parity-guard-and-adversarial-bypass.md)
  (9.5.0) makes a half-wired law a **build failure** — every law needs a gate, a
  detector or a declared exclusion, and a metric — and proves the guard can fail
  by running it against ten broken registries. It found three epistemic mutations
  nobody audited, including one this plan had introduced two releases earlier.
  And it finally tests the detector against the adversary it was built for:
  **eleven illegal states written in raw SQL**, around every gate, against real
  Postgres, each asserted visible in all four instruments — with a lawful problem
  staying silent.

- [ADR-0029: Database Backstops and Scheduled Reconciliation](./docs/adr/0029-database-backstops-and-scheduled-reconciliation.md)
  (9.6.0) completes the ledger-integrity plan. **Postgres itself** now refuses a
  proved claim with nothing supporting it — three of the adversarial suite's
  eleven bypasses stopped being writable, and those tests were inverted to prove
  it. And a scheduled worker finally makes *"periodically revalidates broadly"*
  true: off by default, bounded, observable, and unable to enforce where a
  request could not.

- [ADR-0030: Solved Directions on the Frontier](./docs/adr/0030-solved-directions-on-the-frontier.md)
  (9.7.0) closes three defects that shared one signature: **an unhandled case
  silently became a confident claim.** A reported session solved three
  deliverables and read back a frontier saying nothing had been tried, because
  `TO:SOL` had no case in the mapping and fell through to `FR:UNT` — the same
  value as never having attempted it. The wider defect sat beside it: trial
  outcomes were matched against *construction* ids while `discharges` is a
  foreign key to *directions*, so outcomes only landed when an author happened
  to give the two the same id, and **everywhere else dead routes read as
  untried**. Adds `FR:SOL` — FRAME's only extension to the frozen TRAIL value
  set, declared as such by the alignment generator rather than smuggled into the
  reference — makes `trialToFrontierStatus` return `null` for "moves nothing" so
  no outcome can ever again default into a lie, and derives the direction
  frontier that the authored `directions.status` column had been shadowing,
  reporting the disagreement as `drift` instead of hiding it.

- [ADR-0033: Execution Provenance](./docs/adr/0033-execution-provenance.md)
  (9.10.0) closes the one missing joint in the path FRAME-VISION promises to
  preserve: **evidence had no link to the execution that produced it**, so many
  rows behind one run and many rows behind nothing were indistinguishable.
  `evidence.trialId` and `trials.canaries` make the question askable, and two
  sweep lints report the answer. Both are report-only — a gate would refuse
  citations and hand derivations, which the vision explicitly admits as evidence.

**The agent contract, in one line:** *branch on `code`, dispatch on
`remediation.action`, retry iff `retryable` — never parse `detail`.* Every
rejected write carries the FRAME invariant it violated in `law`, a stable
constraint id in `violations[].rule`, and — where the rule defines a closed set —
the legal target values in `violations[].allowed[]` (an empty array means the
current state is terminal). `GET /errors/{error_class}` dereferences any
envelope's `type`; `GET /frame/vocabulary` serves the live transition matrix.

Where no field edit can satisfy the law, the remediation names the **epistemic
move** instead: `add_evidence`, `record_verification`, `dispose_claim`,
`resolve_conflict`, `raise_strength`, `supersede_instead` — each carrying the
claim or session to act on. A `VRF` write on a bare claim returns `add_evidence`;
after the evidence row it returns `record_verification`; after the verification
row it succeeds, without the agent reading one word of `detail`.

## Conditional writes (concurrent agents)

**The row's `version` is its `ETag`.** Every read and every successful write
returns it; echo it in `If-Match` and the write applies only while the row is
still at that version. Stale → `409 version_conflict` (`retryable`, remediation
`reread_retry`); malformed → `412 precondition_failed`. Omitting the header
performs an unconditional write and is legitimate — but for **N agents on one
ledger it is the difference between a refusal and a silent loss**, because the
lost write still returns `200` and still increments `version`.

Full contract and retry pattern:
[docs/optimistic-concurrency.md](./docs/optimistic-concurrency.md)
([ADR-0020](./docs/adr/0020-optimistic-concurrency-contract.md)).

**This guards one row.** A problem's *graph* is guarded separately: a gated write
locks its problem before reading, so two concurrent writes cannot jointly close a
cycle neither closes alone ([ADR-0021](./docs/adr/0021-gate-serialization-and-mandatory-session.md)).

## Leaning on a claim requires a reviewed session

A premise-bearing write — a justification set, or a `depends_on` edge — must name
the `frameSessionId` doing the leaning, and every premise must be `accepted` in
that session. Omitting it is a `422` with `rule: session-required`, not a silent
pass. The session is **recorded on the row**, so the ledger can say which session
leaned on which claim. `contradicts` stays ungated by design.

Guide: [docs/premise-sessions.md](./docs/premise-sessions.md) · what remains:
[docs/multi-agent-readiness-plan.md](./docs/multi-agent-readiness-plan.md).

## Each session reviews on its own clock

`GET /frame-sessions/{id}/slate` returns the claims **this** session must review:
critical ∪ quarantined ∪ changed-since-my-last-revalidation. Sweeping as a
session advances only that session's watermark, so another agent's sweep cannot
empty your queue. Guide:
[docs/session-review-queue.md](./docs/session-review-queue.md).

## Coordinating with other agents

Two coordination surfaces, neither of which enforces anything — the gates above
do that. `POST /leases` announces that a session is working on a claim or
direction, so a second agent is told **who** holds it and **until when** rather
than duplicating an hour of search; the subject stays writable, because a lease
that could block a write would let a forgotten one strand the ledger.
`GET /frame-sessions/{id}/feed` is a pull feed over the existing outbox, scoped
to the claims that session disposed, so an agent learns a premise moved without
re-reading a whole slate. Guide:
[docs/coordinating-agents.md](./docs/coordinating-agents.md).

An agent's track record is **derived** from its claims — `totalAssertions`,
`confirmedAssertions`, `refutedAssertions`, `disputedAssertions` are computed on
read and refused on write. `trustScore` is `null` by design: a score needs a
weighting policy, and inventing one would be the asserted-not-derived defect it
replaces. Guide: [docs/derived-agent-trust.md](./docs/derived-agent-trust.md).

## Operating a session as an AI agent

[`.claude/skills/frame-problem-solving/SKILL.md`](./.claude/skills/frame-problem-solving/SKILL.md)
is the agent-facing operating guide: the session loop (slate → dispose → work →
sweep → close), the canonical path to a proved claim, the full refusal table
(`law` → `rule` → `remediation` → the move that clears it), and the rules the
API will not let an agent break. It names only identifiers the server actually
emits — `test/architecture/skill-frame-drift.test.ts` fails the build if it ever
names a law, rule, action, error class, route or enum value the code does not.

An MCP server for this API ships from the frame-sdk monorepo
(`@problem-studio/mcp` — 20 tenant tools; errors render `Law`/rule/`allowed`).
This repository itself hosts none; over HTTP, drive the API directly. The
backend is additionally an MCP *client* of doc-ray for citation resolution
([ADR-0005](./docs/adr/0005-resolvable-evidence.md)).

## Stack

- Node.js 22, TypeScript, Fastify 5
- Zod request validation
- Drizzle ORM + PostgreSQL 16
- Profile-aware auth, RBAC, idempotency, and concurrency middleware
- Profile-aware outbox / event relay surface
- problem+json error envelope (RFC 9457)
- Vitest test suite, Dockerfile, docker-compose
- **Uniform CRUD surface** (`src/application/crud`) with real Drizzle persistence
  for every `frame_core` entity

## Quick start

**Local development** — the API runs on the host, Postgres in Docker:

```bash
cp .env.example .env
docker compose up -d db
npm install
npm run db:generate && npm run db:migrate
npm run dev
```

The dev server listens on **`:8080`** (`PORT`, [src/generated/server.ts](src/generated/server.ts)).

**Full stack in Docker** — API + Postgres + Fuseki, migrations applied on boot:

```bash
docker compose up -d --build
curl -s http://localhost:8086/healthz   # -> {"ok":true}
```

Compose publishes the API on host port **`8086`** (container `8080`), Fuseki on
`3030`, and Postgres on `5432` — see [docker-compose.yml](./docker-compose.yml).
The `problem_studio` service `depends_on` both `db` and `fuseki` being healthy,
so a bare `docker compose up` starts all three; there is no API-only variant.

> **Port note.** `:8080` is correct for `npm run dev`; `:8086` is correct for the
> composed stack. Every URL in this repo's docs is one or the other — the
> doc-drift guard (`npm run check:docs`) checks documented ports against
> `docker-compose.yml`.

Health probes: `GET /healthz`, `GET /readyz`. Prometheus metrics: `GET /metrics`
— including `frame_law_refusals_total{law, rule}` and
`frame_gated_writes_total{entity, outcome}` (ADR-0024), which together make
enforcement a **rate** rather than an anecdote:

```promql
sum by (entity) (rate(frame_gated_writes_total{outcome="refused"}[1h]))
  / sum by (entity) (rate(frame_gated_writes_total[1h]))
```

A gate whose refusal rate is flat zero over a long window is either genuinely
unreachable or vestigial. Until conformance detectors exist, this is the only
signal that tells those apart.

API documentation:

- `GET /openapi.json` — the raw OpenAPI 3.1 document.
- `GET /docs` — Swagger UI, served from `@fastify/swagger-ui` against the same document.
- `GET /redoc` — Redoc, with the standalone bundle served locally via `@fastify/static` (no CDN dependency).

For local iteration, use `npm run dev`. `npm start` is a production-mode entrypoint and expects the compiled artifact at `dist/generated/server.js`, so run `npm run build` first if you want to boot the built output locally.

## Task runner

[Makefile](./Makefile) wraps the `package.json` scripts and adds the workspace
hygiene targets npm cannot express. `make help` lists every target; `make verify`
runs the CI gates locally in the same order as
[.github/workflows/ci.yml](./.github/workflows/ci.yml).

`make doctor` is the preflight both of those assume. `verify` proves the code is
correct; `doctor` proves the checkout it runs in is sound, and every assertion is
derived from the files themselves rather than from a hand-maintained list:

| Asserted | Failure it catches |
|---|---|
| Node major agrees across `engines`, `Dockerfile`, and CI | the image ships a runtime nothing tested |
| `package-lock.json` matches `package.json`, and is installed | `npm ci` resolves a tree no local test ran against |
| every `process.env.*` read in `src/` is declared in `.env.example` | an undocumented knob arriving as `undefined` in production |
| every `.env.example` key is referenced by code or infrastructure | a documented knob that configures nothing |
| credential keys are marked `# secret` and left empty; the real `.env` is ignored and untracked | a committed secret |
| `make verify` runs exactly the npm scripts `ci.yml` runs | a CI gate nobody can reproduce locally, or a local gate CI never blocks on |
| every npm script the Makefile calls exists; `make help` and `.PHONY` cover every target | a target that fails only on invocation |
| every README references [DISCLAIMER.md](./DISCLAIMER.md) | the [CLAUDE.md](./CLAUDE.md) mandate silently lapsing |

Optional tooling (`docker`, `python3`, `psql`) is reported but never fatal — its
absence limits which targets are runnable, it does not make the checkout unsound.

Cleanup is tiered by how an artifact is recovered, because "not core" does not
imply "disposable" — several gitignored paths exist only on disk:

| Target | Removes | Recovered by |
|---|---|---|
| `make clean` | `dist/`, `coverage/`, `__pycache__/`, `*.pyc`, `*.tsbuildinfo` | `make build`, `make test-coverage` |
| `make clean-reports` | `docs/erd.svg`, `drift-risk-map.*`, `doc-hygiene-report.md`, `quarantine-*` | re-running the generating tool |
| `make distclean` | the above plus `node_modules/`, `.venv*/` | `make install` |
| `make clean-dry` | nothing — previews the first two tiers | — |

**Never deleted by any target** (gitignored *and* unrecoverable): the real
`.env`, `backups/`, `.agent-tasks/`, `.claude/settings*.json`, and two working
scripts that are ignored yet have no copy in git — `doc-quarantine.sh` and
[scripts/generate_erd.py](./scripts/generate_erd.py).

Since "core" is defined as *git-tracked*, that classification is a hand-mirror of
`.gitignore` and would rot the first time a new artifact appears.
`make clean-audit` asserts the four lists still partition the ignored set and
exits non-zero on an unclassified path.

## Profile matrix

| Feature | mvp | production | event_driven |
|---------|-----|------------|--------------|
| Auth middleware | no | yes | yes |
| RBAC enforcement | no | yes | yes |
| Idempotency middleware | yes | yes | yes |
| Optimistic concurrency (`If-Match` / ETag) | no | yes | yes |
| Rate limiting | no | yes | yes |
| Outbox implementation | db-backed | db-backed | db-backed |
| Webhook delivery relay | yes | yes | yes |
| Kafka publisher | no | no | yes |
| Subscription consumer | no | no | no |

Event relay (no stubs):
- `enqueueEvent(...)` ([src/generated/outbox.ts](src/generated/outbox.ts)) persists a row to the
  `events_outbox` table (transactional — pass the active tx for an atomic enqueue).
  Every CRUD write emits `<Entity>Created/Updated/Deleted`.
- The webhook worker ([src/generated/webhooks/worker.ts](src/generated/webhooks/worker.ts))
  drains pending outbox rows, signs each (HMAC, [signer.ts](src/generated/webhooks/signer.ts)),
  POSTs to active `webhook_subscriptions` whose event filter matches, records a
  `webhook_deliveries` row per attempt, and marks the event `published` / `failed`
  (with retry up to `maxAttempts`). Started on boot ([server.ts](src/generated/server.ts)).
  Subscriptions are seeded from [webhooks/seed.ts](src/generated/webhooks/seed.ts),
  whose `DECLARED_WEBHOOK_SUBSCRIPTIONS` is currently **empty** — the spec declared
  none, so the relay runs with zero subscribers until rows are added to
  `webhook_subscriptions` directly or the declared set is populated.
- `event_driven` additionally fans out to Kafka (publisher) — not enabled here.

## Code layout

| Path | Purpose |
|------|---------|
| `src/generated/buildApp.ts` | Fastify bootstrap with middleware chain |
| `src/generated/server.ts` | Thin entrypoint that builds and listens |
| `src/generated/openapi.ts` | OpenAPI 3.1 document for the HTTP API |
| `src/generated/db/schema.ts` | **Canonical** Drizzle schema, reconciled to `frame_core` (frame_core tables + reshaped problems/claims/facts + kept-alongside spec tables + `idempotency_keys`) |
| `src/generated/handlers/commands/*` | Kept-alongside command handlers with real persistence — `AskQuestion`, `CommitSession`, `CreateSource`, `CreateStudio`, `ResolveQuestion`. The claim-transition commands were **removed** (see *Removed* below); plain create/get for problems/claims/facts retired in favor of the CRUD layer |
| `src/generated/handlers/queries/*` | Query handlers (nested lists kept alongside) |
| `src/generated/middleware/*` | Auth, rate limiting, tenancy, idempotency, concurrency, RBAC, observability (`auth` · `rateLimit` · `tenant` · `idempotency` · `concurrency` · `rbac` · `observability`) |
| `src/generated/outbox.ts` | DB-backed outbox enqueue path for all profiles; Kafka fan-out is added under `event_driven` |
| `src/application/crud/*` | Uniform CRUD surface for the `frame_core` domain — Zod schemas (`entities.ts`), real-persistence handlers (`factory.ts`), route/RBAC/OpenAPI registration (`register.ts`) |
| `src/application/reasoning/routes.ts` | FRAME Phase 2 reasoning API: advisory canonical-triple extraction, OWL-style inference, and reviewed SQL propagation |
| `src/domain`, `src/infrastructure` | Reserved extension zones for additional code |
| `docs/frame-core-reconciliation.md` | Source of truth, reconciliation decisions, migrations, PII, known limitations |

## Working with the codebase

- The whole tree is operator-maintained. `src/generated/db/schema.ts` is the
  canonical, hand-reconciled Drizzle schema, and `router.ts`/`buildApp.ts`
  mount the CRUD layer. Do not infer automation ownership from the historical
  `src/generated` directory name.
- When debugging runtime drift, inspect `src/generated/openapi.ts`,
  `src/generated/router.ts`, `src/generated/db/schema.ts`, and
  `src/application/crud/register.ts` — these describe the CRUD surface, its route
  wiring, and the persistence model. They are **not** the whole HTTP surface:
  the admin control plane, RDF, evaluation, FRAME, dedup-review, and
  papers/import routes register themselves from `src/application/**` (see
  [Other registered routes](#other-registered-routes)). `GET /openapi.json` on a
  running server is the only complete inventory.

## HTTP surface

### CRUD (frame_core domain — real persistence)

Full CRUD for every `frame_core` entity, registered by `src/application/crud`:

```
POST   /{resource}          GET  /{resource}        (list; ?limit&offset)
GET    /{resource}/{id}      PATCH /{resource}/{id}   DELETE /{resource}/{id}
```

Resources (46): `problems`, `agents`, `claims`, `works`, `quotations`,
`evidence`, `citations`, `verifications`, `findings`, `facts`,
`claim-resolutions`, `watch-conditions`, `observations`,
`claim-relationships`, `clauses`, `clause-status-updates`, `constructions`,
`obstructions`, `reductions`, `formal-models`, `frame-sessions`, `session-assessments`, `justification-sets`,
`proposed-trials`, `status-corrections`, `directions`, `resumptions`,
`attack-plans`, `review-patches`, `tooling-updates`, `archived-records`,
`trials`, `trial-artifacts`, `gate-records`, `structural-scans`,
`breakthrough-classifications`, `fact-relationships`, `disputes`,
`claim-corrections`, `claim-audit-log`, `entity-equivalences`,
`property-equivalences`, `ontology-axioms`, `canonical-triple-candidates`,
`reasoning-inferences`, `limitations`.
Each operation runs the production middleware chain
(authenticate → rate-limit → tenant → idempotency → Zod validation → RBAC →
persist). Writes require role `researcher`/`admin`; reads also admit `viewer`.

### Deduplication (FRAME Phase 0 — hash-only)

`POST /claims` and `POST /facts` run a deduplication gate before persisting
([src/domain/dedup.ts](./src/domain/dedup.ts), wired in
[src/application/crud/factory.ts](./src/application/crud/factory.ts)):

1. The `statement` is **canonicalized** — Unicode NFKC, lowercased, whitespace
   collapsed, trailing sentence punctuation stripped — and **SHA-256 hashed**.
2. If a row with the same hash already exists **within the same problem**, the
   create is rejected with **`409 duplicate_resource`** whose `detail` names the
   existing row. Otherwise the row is stamped with `canonicalForm`,
   `canonicalHashValue`, `deduplicationConfidence`, `deduplicatedAt`.
3. Every decision (accept or reject) is logged to the `deduplication_results`
   audit table (product-definition §7.1). A `PATCH` that edits `statement`
   re-canonicalizes the hash.

This exact gate is **hash-only**: it catches verbatim and whitespace/case/
punctuation restatements. Semantic work is layered after it: curated
entity/property equivalences raise review-only duplicate signals, the RDF/SPARQL
surface is available through the Phase 1 routes, and Phase 2 extraction/inference
outputs are stored as advisory candidates until explicitly accepted.

### Reasoning Engine (FRAME Phase 2 — advisory)

- `POST /problems/{problemId}/reasoning/extract` creates
  `canonical_triple_candidates` from raw text. Set `CANONICAL_EXTRACTOR_URL` to
  use an external NLP/LLM extractor; otherwise the backend uses the deterministic
  pattern extractor. No extractor output directly mutates claims/facts.
- `POST /canonical-triple-candidates/{id}/resolve` accepts or rejects a candidate.
  Accepted candidates targeting `claims` or `facts` materialize
  `subject`/`predicate`/`object` onto the source row.
- `POST /problems/{problemId}/reasoning/infer` runs OWL-style inference over
  `ontology_axioms` plus curated equivalences and writes `reasoning_inferences`.
  Set `OWL_REASONER_URL` to use an external HermiT/Pellet wrapper; otherwise the
  local deterministic fragment handles transitive subsumption, mutual-subsumption
  equivalence, and domain/range propagation.
- `POST /reasoning-inferences/{id}/resolve` accepts or rejects an inference.
  Accepted equivalences materialize into `entity_equivalences` /
  `property_equivalences`; accepted subsumption/domain/range inferences
  materialize into `ontology_axioms`.

### Kept-alongside (spec workflow — persist via the repo layer)

- Studio/session: `POST /studios`, `POST /studios/{id}/sessions`
- Questions: `POST /questions`, `POST /questions/{id}/resolve`
- Sources: `POST /sources`, `GET /sources/{id}`
- Nested lists: `GET /problems/{problemId}/{claims,studios,facts,sources}`

These persist against the unchanged spec tables (`studios`, `sessions`,
`questions`, `sources`) through `src/generated/repos`.

### Other registered routes

Beyond the CRUD surface above, these routes are registered from
`src/application/**`. `GET /openapi.json` is the authoritative inventory.

| Area | Routes | Registered in |
|---|---|---|
| Admin control plane (19, `ops_admin` only) | `GET/POST /admin/tenants`, `GET /admin/tenants/{id}`, `GET /admin/usage`, and per-tenant `suspend` · `reactivate` · `offboard` · `usage` · `recovery-policy` · `model-configs/{service}` · `api-keys` (+ `rotate`, `revoke`) · `memberships` | [tenancy/routes.ts](./src/application/tenancy/routes.ts) |
| RDF / triple store (Phase 1) | `POST /sparql`, `POST /problems/{id}/sync`, `POST /problems/{id}/rdf/query`, `GET /problems/{id}/export`, `GET /problems/{id}/validate` | [rdf/](./src/application/rdf/) |
| Evaluation | `GET /problems/{id}/metrics`, `GET /problems/{id}/brief`, `GET /problems/{id}/generativeness` | [evaluation/](./src/application/evaluation/) |
| FRAME | `GET /frame/vocabulary`, `GET /frame/laws`, `GET /problems/{id}/dossier`, `GET /problems/{id}/frontier` | [frame/](./src/application/frame/) |
| Scheduled reconciliation (ADR-0029) | `RECONCILE_WORKER_ENABLED` — off by default; a bounded, observable tick that cannot enforce where a request could not | [frame/reconcile-worker.ts](./src/application/frame/reconcile-worker.ts) |
| Reconciliation (ADR-0027) | `POST /problems/{id}/reconcile`, `GET /problems/{id}/conformance-findings`, `GET /system/state` — run the detector, read what it found, and see which laws nothing checks | [frame/reconcile.ts](./src/application/frame/reconcile.ts), [frame/system-state.ts](./src/application/frame/system-state.ts) |
| Provenance (ADR-0026) | `GET /claim-audit-log` — authored **and** system-derived mutations; `claims.writePath` says whether a row came through this API | [audit/](./src/application/audit/), [conformance.ts](./src/domain/conformance.ts) |
| Resolvable evidence (ADR-0005) | `POST /quotations/{id}/resolve` — check a quotation against the doc-ray/scrapper span its `sourceLocator` cites; mints a GT-4 gate record (`DOC_RAY_URL`/`SCRAPPER_URL` hooks) | [quotations/](./src/application/quotations/) |
| Dedup review | `GET /dedup-reviews`, `POST /dedup-reviews/{id}/resolve` | [dedup-review.ts](./src/application/dedup-review.ts) |
| Papers / import | `GET /problems/{id}/paper`, `POST /problems/{id}/import`, `POST /problems/{id}/bibliography/import` | [papers/](./src/application/papers/), [import/](./src/application/import/) |
| Observability | `GET /metrics` (Prometheus) — HTTP series plus per-law enforcement counters (ADR-0024) | [observability.ts](./src/generated/middleware/observability.ts) |

> **Removed:** the spec claim-lifecycle transition commands
> (`POST /claims/{id}/{submit,verify,contest,refute,supersede,retract}`). Their
> state vocabulary (`proposed`/`under_verification`/`verified`/`contested`/
> `retracted`) and the `claim.verifications` column do not exist under
> frame_core. **Claim state is now the 2-D pair `(quality_status × lifecycle_phase)`**
> (FRAME DM-1). The `asserted/assumed/proven/refuted/superseded` label is
> **derived from that pair** by `frameLifecycleLabel()` and then persisted to the
> `claims.lifecycle_status` column, which `applyFrameClaimState()`
> ([crud/factory.ts](./src/application/crud/factory.ts)) materializes and
> validates on every write — it is a derivation, not an independently writable
> field. The confidence band is likewise derived.
> State changes via `PATCH /claims/{id}`, with history in `claim_audit_log`. See
> [docs/frame-adoption-plan.md](./docs/frame-adoption-plan.md) for the FRAME model.

## Working with the source of truth

- `src/generated/db/schema.ts` is the canonical `frame_core` schema (source of
  truth); the FRAME data model it converges toward is `static/refs/schemas/frame-schema.ts`.
  The surrounding `src/generated` namespace is historical and does not change
  the operator-owned status of the file.
- Put durable custom code in the extension zones: domain rules in `src/domain`,
  application/orchestration in `src/application` (the CRUD layer lives here), and
  adapters in `src/infrastructure`.
- Generate migrations from the canonical schema with `npm run db:generate`; the
  `drizzle/0000_*` baseline is stale (reset instructions in the reconciliation doc).
- For JWT verification, configure `JWKS_URI`, `OAUTH_AUDIENCE`, and
  `OIDC_ISSUER_URL` from `.env.example` — the **unsuffixed** names are the ones
  the auth middleware reads. `SCHEME_VERIFIERS`
  ([middleware/auth.ts](./src/generated/middleware/auth.ts)) maps the single
  `bearerAuth` scheme to exactly those three variables; this spec declares one
  bearer scheme, so no `__<SCHEME>`-suffixed variant is read anywhere. With no
  `JWKS_URI` set, the middleware verifies local HMAC `local.<payload>.<sig>`
  tokens signed with `AUTH_ACCESS_TOKEN_SECRET`.
- Tenant backup/DR knobs (`TENANT_BACKUP_EXPIRY_WINDOW_DAYS`,
  `TENANT_BACKUP_RPO_MINUTES`, `TENANT_BACKUP_RTO_MINUTES`,
  `TENANT_RESTORE_DRILL_INTERVAL_DAYS`) are read in
  [config.ts](./src/generated/config.ts) and are **advisory/read-only** — they
  are reported by the recovery-policy route, not enforced.
