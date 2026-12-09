---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5.5 via Claude Code — moved from README.md (Claude Opus 4.8 and later sessions)"
  date: "2026-12-09"
---

# HTTP API reference

This work is subject to the methodological caveats and commitments described in
[@DISCLAIMER.md](../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable
> reference should be taken for granted.

↑ [Documentation index](../README.md) · [Root README](../../README.md)

**`GET /openapi.json` on a running server is the only complete inventory.** This
page explains the surface; it does not replace the document. The same OpenAPI 3.1
document is rendered at `GET /docs` (Swagger UI) and `GET /redoc` (Redoc, bundle
served locally — no CDN).

## The agent contract

*Branch on `code`, dispatch on `remediation.action`, retry iff `retryable` —
never parse `detail`.* Every rejected write is an RFC 9457 problem+json envelope
carrying the FRAME invariant it violated in `law`, a stable constraint id in
`violations[].rule`, and — where the rule defines a closed set — the legal target
values in `violations[].allowed[]` (an empty array means the current state is
terminal). `GET /errors/{error_class}` dereferences any envelope's `type`;
`GET /frame/vocabulary` serves the live transition matrix; `GET /frame/laws`
resolves every `law` value.

Where no field edit can satisfy the law, the remediation names the **epistemic
move** instead: `add_evidence`, `record_verification`, `dispose_claim`,
`resolve_conflict`, `raise_strength`, `supersede_instead` — each carrying the
claim or session to act on. A `VRF` write on a bare claim returns `add_evidence`;
after the evidence row it returns `record_verification`; after the verification
row it succeeds, without the agent reading one word of `detail`.

Decisions: [ADR-0001](../adr/0001-agent-actionable-error-envelope.md),
[ADR-0015](../adr/0015-agent-navigable-error-envelope.md),
[ADR-0016](../adr/0016-epistemic-remediation-vocabulary.md). Full contract:
[frame-vocabulary §12](../../static/refs/human-readable/frame-vocabulary.md).

Concurrency (`If-Match`/`ETag`), the mandatory acting session on premise-bearing
writes, per-session review queues and leases are covered in
[multi-agent.md](../guides/multi-agent.md).

## CRUD — the `frame_core` domain

Full CRUD for every `frame_core` entity, registered by `src/application/crud`
(schemas in `entities.ts`, persistence in `factory.ts`, routes/RBAC/OpenAPI in
`register.ts`):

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

`npm run check:docs` fails if that list drifts from
[entities.ts](../../src/application/crud/entities.ts).

### Claim state

Claim state is the 2-D pair `(quality_status × lifecycle_phase)` (FRAME DM-1).
The `asserted/assumed/proven/refuted/superseded` label is **derived from that
pair** by `frameLifecycleLabel()` and persisted to `claims.lifecycle_status`,
which `applyFrameClaimState()` ([crud/factory.ts](../../src/application/crud/factory.ts))
materializes and validates on every write — a derivation, not an independently
writable field. The confidence band is likewise derived. State changes via
`PATCH /claims/{id}`, with history in `claim_audit_log`. The complete legality
relation is drawn in [frame-state-machine.md](./frame-state-machine.md); the
model is described in [frame-adoption-plan.md](../history/frame-adoption-plan.md).

The spec-era transition commands
(`POST /claims/{id}/{submit,verify,contest,refute,supersede,retract}`) were
**removed** with the `frame_core` reconciliation; their state vocabulary does not
exist under `frame_core`.

### Deduplication (FRAME Phase 0 — hash-only)

`POST /claims` and `POST /facts` run a deduplication gate before persisting
([src/domain/dedup.ts](../../src/domain/dedup.ts)):

1. The `statement` is **canonicalized** — Unicode NFKC, lowercased, whitespace
   collapsed, trailing sentence punctuation stripped — and **SHA-256 hashed**.
2. If a row with the same hash already exists **within the same problem**, the
   create is rejected with **`409 duplicate_resource`** whose `detail` names the
   existing row. Otherwise the row is stamped with `canonicalForm`,
   `canonicalHashValue`, `deduplicationConfidence`, `deduplicatedAt`.
3. Every decision (accept or reject) is logged to the `deduplication_results`
   audit table. A `PATCH` that edits `statement` re-canonicalizes the hash.

This gate catches verbatim and whitespace/case/punctuation restatements only.
Curated entity/property equivalences raise review-only duplicate signals
(`GET /dedup-reviews`, `POST /dedup-reviews/{id}/resolve`).

## Reasoning engine (FRAME Phase 2 — advisory)

Spec: [phase2-reasoning-layer-spec.md](../architecture/phase2-reasoning-layer-spec.md).
No extractor or reasoner output mutates claims or facts until explicitly accepted
(PALS's Law).

- `POST /problems/{problemId}/reasoning/extract` creates
  `canonical_triple_candidates` from raw text. Set `CANONICAL_EXTRACTOR_URL` to
  use an external NLP/LLM extractor; otherwise the deterministic pattern
  extractor runs.
- `POST /canonical-triple-candidates/{id}/resolve` accepts or rejects a
  candidate. Accepted candidates targeting `claims` or `facts` materialize
  `subject`/`predicate`/`object` onto the source row.
- `POST /problems/{problemId}/reasoning/infer` runs OWL-style inference over
  `ontology_axioms` plus curated equivalences and writes `reasoning_inferences`.
  Set `OWL_REASONER_URL` to use an external HermiT/Pellet wrapper; otherwise the
  local fragment handles transitive subsumption, mutual-subsumption equivalence,
  and domain/range propagation.
- `POST /reasoning-inferences/{id}/resolve` accepts or rejects an inference.
  Accepted equivalences materialize into `entity_equivalences` /
  `property_equivalences`; accepted subsumption/domain/range inferences into
  `ontology_axioms`.

## Other registered routes

| Area | Routes | Registered in |
|---|---|---|
| FRAME | `GET /frame/vocabulary`, `GET /frame/laws`, `GET /problems/{id}/dossier`, `GET /problems/{id}/frontier`, `POST /problems/{id}/sweep`, `POST /problems/{id}/merge`, `GET /frame-sessions/{id}/slate`, `GET /frame-sessions/{id}/feed`, `/leases`, `GET /problems/{id}/leases` | [frame/](../../src/application/frame/), [frontier.ts](../../src/application/frontier.ts) |
| Ledger integrity | `POST /problems/{id}/reconcile`, `GET /problems/{id}/conformance-findings`, `GET /system/state`, `GET /claim-audit-log` — see [ledger-integrity.md](../guides/ledger-integrity.md) | [frame/](../../src/application/frame/), [audit/](../../src/application/audit/) |
| RDF / triple store (Phase 1) | `POST /sparql`, `POST /problems/{id}/sync`, `POST /problems/{id}/rdf/query`, `GET /problems/{id}/export`, `GET /problems/{id}/validate` | [rdf/](../../src/application/rdf/) |
| Evaluation | `GET /problems/{id}/metrics`, `GET /problems/{id}/brief`, `GET /problems/{id}/generativeness` | [evaluation/](../../src/application/evaluation/) |
| Resolvable evidence ([ADR-0005](../adr/0005-resolvable-evidence.md)) | `POST /quotations/{id}/resolve` — checks a quotation against the doc-ray/scrapper span its `sourceLocator` cites and mints a GT-4 gate record (`DOC_RAY_URL`/`SCRAPPER_URL`) | [quotations/](../../src/application/quotations/) |
| Papers / import | `GET /problems/{id}/paper`, `POST /problems/{id}/import`, `POST /problems/{id}/bibliography/import` | [papers/](../../src/application/papers/), [import/](../../src/application/import/) |
| Self-service identity ([ADR-0018](../adr/0018-self-service-identity.md)) | `POST /auth/register`, `POST /auth/login`, `GET /auth/me`; bearer-only `/tenant/model-configs[/{service}]`, `/tenant/api-keys[/{keyId}/revoke]` | [auth/](../../src/application/auth/) |
| Demo sessions ([ADR-0019](../adr/0019-guided-demo-sessions.md)) | `POST /demo/sessions` — 404 unless `DEMO_MODE` | [demo/](../../src/application/demo/) |
| Admin control plane (`ops_admin` only) | `GET/POST /admin/tenants`, `GET /admin/tenants/{id}`, `GET /admin/usage`, and per-tenant `suspend` · `reactivate` · `offboard` · `usage` · `recovery-policy` · `model-configs/{service}` · `api-keys` (+ `rotate`, `revoke`) · `memberships` — spec: [admin-control-plane-api-spec.md](../architecture/admin-control-plane-api-spec.md) | [tenancy/routes.ts](../../src/application/tenancy/routes.ts) |
| Kept-alongside spec workflow | `POST /studios`, `POST /studios/{id}/sessions`, `POST /questions`, `POST /questions/{id}/resolve`, `POST /sources`, `GET /sources/{id}`, `GET /problems/{problemId}/{claims,studios,facts,sources}` — persist to the `studios`/`sessions`/`questions`/`sources` tables via `src/generated/repos` | `src/generated/handlers/` |
| Operations | `GET /healthz`, `GET /readyz`, `GET /metrics` (Prometheus) | [observability.ts](../../src/generated/middleware/observability.ts) |

### Enforcement metrics

`GET /metrics` includes `frame_law_refusals_total{law, rule}` and
`frame_gated_writes_total{entity, outcome}`
([ADR-0024](../adr/0024-law-registry-and-enforcement-telemetry.md)), which together
make enforcement a **rate** rather than an anecdote:

```promql
sum by (entity) (rate(frame_gated_writes_total{outcome="refused"}[1h]))
  / sum by (entity) (rate(frame_gated_writes_total[1h]))
```

A gate whose refusal rate is flat zero over a long window is either genuinely
unreachable or vestigial.

## Profiles

The `specforge.profile` in `package.json` selects the middleware set.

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

## Events and webhooks

- `enqueueEvent(...)` ([outbox.ts](../../src/generated/outbox.ts)) persists a row
  to `events_outbox` (transactional — pass the active tx for an atomic enqueue).
  Every CRUD write emits `<Entity>Created/Updated/Deleted`.
- The webhook worker ([webhooks/worker.ts](../../src/generated/webhooks/worker.ts))
  drains pending outbox rows, signs each with HMAC
  ([signer.ts](../../src/generated/webhooks/signer.ts)), POSTs to active
  `webhook_subscriptions` whose event filter matches, records a
  `webhook_deliveries` row per attempt, and marks the event `published` /
  `failed` (retrying up to `maxAttempts`). It starts on boot.
- Subscriptions are seeded from [webhooks/seed.ts](../../src/generated/webhooks/seed.ts),
  whose `DECLARED_WEBHOOK_SUBSCRIPTIONS` is currently **empty** — the relay runs
  with zero subscribers until rows are added to `webhook_subscriptions`.
- `event_driven` additionally fans out to Kafka — not enabled here.

## Authentication

Configure `JWKS_URI`, `OAUTH_AUDIENCE` and `OIDC_ISSUER_URL` from `.env.example`
for JWT verification — the **unsuffixed** names are the ones
[middleware/auth.ts](../../src/generated/middleware/auth.ts) reads; it maps the
single `bearerAuth` scheme to exactly those three variables. With no `JWKS_URI`
set, the middleware verifies local HMAC `local.<payload>.<sig>` tokens signed
with `AUTH_ACCESS_TOKEN_SECRET`. API keys (`x-api-key`) are managed per tenant
through the admin and `/tenant/*` surfaces.

Tenant backup/DR knobs (`TENANT_BACKUP_EXPIRY_WINDOW_DAYS`,
`TENANT_BACKUP_RPO_MINUTES`, `TENANT_BACKUP_RTO_MINUTES`,
`TENANT_RESTORE_DRILL_INTERVAL_DAYS`) are read in
[config.ts](../../src/generated/config.ts) and are **advisory** — reported by the
recovery-policy route, not enforced.

## API evolution

One version in production, whole-API semver, every break changelogged
([ADR-0006](../adr/0006-api-evolution-policy.md)). Breaking releases are marked
in [CHANGELOG.md](../../CHANGELOG.md).
