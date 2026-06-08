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

```bash
cp .env.example .env
docker compose up -d db
npm install
npm run db:generate && npm run db:migrate
npm run dev
```

The HTTP service starts on `:8080`. Health probes: `GET /healthz`, `GET /readyz`.

API documentation:

- `GET /openapi.json` — the raw OpenAPI 3.1 document.
- `GET /docs` — Swagger UI, served from `@fastify/swagger-ui` against the same document.
- `GET /redoc` — Redoc, with the standalone bundle served locally via `@fastify/static` (no CDN dependency).

For local iteration, use `npm run dev`. `npm start` is a production-mode entrypoint and expects the compiled artifact at `dist/generated/server.js`, so run `npm run build` first if you want to boot the built output locally.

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
  (with retry up to `maxAttempts`). Started on boot ([server.ts](src/generated/server.ts));
  subscriptions are seeded from config via [webhooks/seed.ts](src/generated/webhooks/seed.ts).
- `event_driven` additionally fans out to Kafka (publisher) — not enabled here.

## Code layout

| Path | Purpose |
|------|---------|
| `src/generated/buildApp.ts` | Fastify bootstrap with middleware chain |
| `src/generated/server.ts` | Thin entrypoint that builds and listens |
| `src/generated/openapi.ts` | OpenAPI 3.1 document for the HTTP API |
| `src/generated/db/schema.ts` | **Canonical** Drizzle schema, reconciled to `frame_core` (frame_core tables + reshaped problems/claims/facts + kept-alongside spec tables + `idempotency_keys`) |
| `src/generated/handlers/commands/*` | Command handlers (echo). Claim-transition commands kept alongside; plain create/get for problems/claims/facts retired in favor of the CRUD layer |
| `src/generated/handlers/queries/*` | Query handlers (nested lists kept alongside) |
| `src/generated/middleware/*` | Auth, tenancy, idempotency, concurrency, observability |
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
  `src/application/crud/register.ts` — together these describe the full HTTP
  surface, route wiring, and persistence model.

## HTTP surface

### CRUD (frame_core domain — real persistence)

Full CRUD for every `frame_core` entity, registered by `src/application/crud`:

```
POST   /{resource}          GET  /{resource}        (list; ?limit&offset)
GET    /{resource}/{id}      PATCH /{resource}/{id}   DELETE /{resource}/{id}
```

Resources (43): `problems`, `agents`, `claims`, `works`, `quotations`,
`evidence`, `citations`, `verifications`, `findings`, `facts`,
`claim-resolutions`, `watch-conditions`, `observations`,
`claim-relationships`, `clauses`, `clause-status-updates`, `constructions`,
`obstructions`, `reductions`, `formal-models`, `frame-sessions`,
`proposed-trials`, `status-corrections`, `directions`, `resumptions`,
`attack-plans`, `review-patches`, `tooling-updates`, `archived-records`,
`trials`, `gate-records`, `structural-scans`,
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

> **Removed:** the spec claim-lifecycle transition commands
> (`POST /claims/{id}/{submit,verify,contest,refute,supersede,retract}`). Their
> state vocabulary (`proposed`/`under_verification`/`verified`/`contested`/
> `retracted`) and the `claim.verifications` column do not exist under
> frame_core. **Claim state is now the 2-D pair `(quality_status × lifecycle_phase)`**
> (FRAME DM-1); the `asserted/assumed/proven/refuted/superseded` lifecycle and the
> confidence band are **derived views** (`frameLifecycleLabel()`), not stored truth.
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
- For multi-region JWT specs, configure the suffixed verifier env vars from
  `.env.example` (`JWKS_URI__<SCHEME>`, `OAUTH_AUDIENCE__<SCHEME>`,
  `OIDC_ISSUER_URL__<SCHEME>`) — the names the auth middleware actually reads.
