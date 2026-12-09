---
title: Problem Studio — Product, Features & Tiering
author: Claude (Anthropic), under the system-architect skill
date: 2026-06-08
disclaimer: |
  Nothing in this document should be taken for granted. Capability claims are
  traced to file + symbol evidence in this repo at HEAD (line numbers are
  deliberately avoided — they rotted once already); verify independently. The
  tier matrix (§4) is a PROPOSAL — a product decision, not an implemented fact.
  As of this writing the `tenants.plan` column gates nothing in code (§5);
  every limit is a global env var. Sections 6–7 describe work that does NOT yet
  exist.
status: proposal
---

# Problem Studio — Product, Features & Tiering

> **Purpose.** A single map of *what the product does today*, a *proposed tier
> structure*, and the two enablers that must be built to make tiering real:
> (6) a plan→entitlement **policy layer** and (7) a **feature-toggle**
> capability. Use this to drive packaging and pricing conversations and to
> scope the enforcement work.

## 1. What Problem Studio is

A **multi-tenant SaaS backend for FRAME-based reasoning** on hard scientific /
mathematical problems. It lets teams (human + AI agents) capture a problem,
accumulate claims/facts/evidence under a rigorous lifecycle, attack it with
tracked strategies (trials), and optionally enrich it with AI-assisted semantic
extraction and a knowledge-graph surface — all under per-tenant isolation,
metering, and governance.

Two planes (`docs/architecture/saas-readiness-architecture.md`):
- **Control plane** — `tenants`, `memberships`, `api_keys`, `tenant_model_configs`, `tenant_deletion_certificates`, usage events, recovery policy.
- **Application plane** — 43 `frame_core` entities (CRUD), FRAME workflows, the reasoning engine, RDF/SPARQL, bibliographic import — all tenant-scoped and enforced by Postgres **RLS** (`drizzle/0022_tenant_rls_enforce.sql`).

Architectural posture worth pricing around: **deterministic-first**. Every
AI/LLM capability has a free, local, deterministic fallback; external models are
optional paid enhancements treated as untrusted advisory output (PALS's Law).
This makes "AI on/off" a clean tiering seam rather than a hard dependency.

## 2. Capability inventory (what exists today)

Status: **GA** = implemented & tested · **Partial** = present, incomplete/unseeded · **Spec-only** = referenced but not implemented. "Current gating" = how it is switched *today* (almost always global, not per-plan).

> **Citation convention.** Evidence cites a **file + symbol** (e.g.
> `tenancy/routes.ts createDeletionCertificate()`), not a bare line number. Line
> numbers in this doc rotted once already — every `tenancy/routes.ts:NNN`
> citation broke when that file grew from 455 to 1060 lines in commit `7074064`.
> Symbols survive refactors; line numbers do not.

### 2.1 Foundation (always-on)
| Capability | Status | Current gating | Evidence |
|---|---|---|---|
| Uniform CRUD over 43 `frame_core` entities | GA | always-on | `src/application/crud/{entities,factory,register}.ts` |
| Tenant isolation (denormalized `tenant_id` + FORCE RLS) | GA | always-on | `drizzle/0021_tenant_id_expand.sql`, `drizzle/0022_tenant_rls_enforce.sql`; `src/generated/db.ts` `withTenant()` |
| RBAC (`admin`/`researcher`/`viewer` + global `ops_admin`) | GA | always-on | `src/generated/middleware/rbac.ts` |
| Idempotency-Key dedup; optimistic concurrency (ETag/If-Match) | GA | always-on | `middleware/idempotency.ts`,`concurrency.ts` |
| Rate limiting — per-principal **and** per-tenant token buckets | GA | `RATE_LIMIT_RPS` (default 20, global, per-principal) **+** `TENANT_RATE_LIMIT_RPS` (per-tenant bucket, default `0` = off) | `middleware/rateLimit.ts` `quotaKeys()`/`rateLimit()`; `config.ts` `RUNTIME_CONFIG.tenantRateLimitRps` |
| Transactional outbox + usage metering events | GA | always-on | `src/generated/outbox.ts`; `crud/factory.ts` `recordApiCallUsage()` |
| OpenAPI 3.1 / Swagger / Redoc; `/healthz` `/readyz` `/metrics` | GA | always-on | `src/generated/buildApp.ts` |

### 2.2 Knowledge & evidence
| Capability | Status | Current gating | Evidence |
|---|---|---|---|
| Problems, claims, facts, agents, works | GA | always-on | `crud/entities.ts` |
| Claim lifecycle (2-D `quality_status × lifecycle_phase`) + immutable `claim_audit_log` | GA | always-on | `src/domain/frame-core.ts` `isLegalClaimState()`; `crud/factory.ts` `applyFrameClaimState()` |
| Evidence/citation/quotation/finding substantiation rules | GA | always-on | `crud/entities.ts` `Evidence` entity def |
| Hash-only dedup (Phase 0) on claims/facts | GA | always-on | `src/domain/dedup.ts` |
| Semantic dedup (Phase 1a) + human review queue | GA | always-on | `src/application/dedup-review.ts` |

### 2.3 Formal reasoning & FRAME workflow (power-user)
| Capability | Status | Current gating | Evidence |
|---|---|---|---|
| Trials / proposed-trials / frontier derivation | GA | always-on | `crud/entities.ts` `ProposedTrial` entity def; `src/application/frontier.ts` |
| Formal models, constructions, obstructions, reductions, clauses/gates | GA | always-on | `crud/entities.ts` `Clause` entity def |
| BCP breakthrough classification + structural scans | GA | always-on | `crud/entities.ts` `BreakthroughClassification` entity def |
| Problem dossier (one-call read model) | GA | always-on | `src/application/frame/dossier.ts` |
| Studios/sessions, questions (ask/resolve), sources | GA | always-on | `src/generated/handlers/commands/*` |
| Academic paper import/export (lossy, deterministic) | GA | always-on | `src/application/papers/*` |

### 2.4 AI-assisted reasoning (the paid seam)
| Capability | Status | Current gating | Evidence |
|---|---|---|---|
| Canonical triple extraction — **local deterministic** | GA | always-on, free | `src/domain/canonical-triples.ts` |
| Canonical triple extraction — **external LLM** (OpenAI/Anthropic/Ollama) | GA | `CANONICAL_EXTRACTOR_URL` (global) or `tenant_model_configs` | `src/external-services/provider-adapters.ts` |
| OWL inference — **local fragment** | GA | always-on, free | `src/infrastructure/owl-reasoner.ts` `localOwlReason()` |
| OWL inference — **external reasoner** | GA | `OWL_REASONER_URL` (global) or `tenant_model_configs` | `owl-reasoner.ts` `runOwlReasoner()` |
| Advisory review/resolve (candidates → claims/facts/axioms) | GA | always-on | `src/application/reasoning/routes.ts` `resolveTripleCandidate()`/`resolveInference()` |
| **External-reasoning monthly spend cap** | GA | `TENANT_EXTERNAL_REASONING_MONTHLY_SPEND_LIMIT_CENTS` (global; 0 = unlimited) | `reasoning/routes.ts` `enforceExternalReasoningSpendLimit()` |
| Bring-your-own-model (per-tenant endpoint/key) | GA | `tenant_model_configs` table | `tenancy/routes.ts` `upsertTenantModelConfig()` |
| Circuit breaker on external services | GA | always-on | `src/infrastructure/external-circuit-breaker.ts` |

### 2.5 Semantic / knowledge-graph surface
| Capability | Status | Current gating | Evidence |
|---|---|---|---|
| RDF export (deterministic SQL→Turtle) | GA | always-on | `src/application/rdf/export.ts` |
| Fuseki sync + curated SPARQL (named graph per tenant+problem) | GA | `FUSEKI_URL` (global; 501 if unset) | `src/infrastructure/triplestore.ts` `tripleStoreConfig()` |
| Curated ontology layer (entity/property equivalences, axioms) | GA | always-on | `crud/entities.ts` `EntityEquivalence` entity def |
| Bibliographic import (ArXiv/PubMed) | GA | `ARXIV_API_URL`/`PUBMED_API_URL` (default public) | `src/infrastructure/bibliographic-fetch.ts` |

### 2.6 Governance, security, compliance
| Capability | Status | Current gating | Evidence |
|---|---|---|---|
| API-key auth (hash-only) | GA | always available | `middleware/auth.ts` `hashApiKey()`/`lookupApiKey()` |
| OIDC/JWT bearer auth (JWKS); multi-region suffixed issuers | GA | `JWKS_URI`(+`__SCHEME`) | `middleware/auth.ts` `SCHEME_VERIFIERS` |
| PII encryption at rest (AES-256-GCM, Agent fields) | GA | `PII_ENCRYPTION_KEY_BASE64` (global key) | `src/application/compliance/piiEncryption.ts` |
| Per-tenant usage report | GA | `ops_admin` only | `tenancy/routes.ts` `tenantUsage()` |
| Tenant deletion certificates (verified erasure) | GA | always-on at offboard | `tenancy/routes.ts` `createDeletionCertificate()` |

### 2.7 Operations, DR, integration
| Capability | Status | Current gating | Evidence |
|---|---|---|---|
| Backup/DR policy (RPO/RTO/restore-drill/retention) | Partial | `TENANT_BACKUP_*` (global, **read-only/advisory**) | `config.ts` `tenantBackup*()` getters; `tenancy/routes.ts` `tenantRecoveryPolicy()`/`recoveryPolicyForTenant()` |
| Webhook delivery relay (HMAC-signed, retried) | Partial | implemented but `DECLARED_WEBHOOK_SUBSCRIPTIONS = []` (unseeded) | `src/generated/webhooks/*` |
| Kafka publisher / subscription consumer (`event_driven`) | Spec-only | not implemented | README §profile; `router.ts` `NON_HTTP_BINDINGS` |
| Runtime "profile" (mvp/production/event_driven) | Spec-only | `package.json specforge.profile` **never read** | §5 |

## 3. The tiering axes (the dials that already exist)

These are the levers packaging can pull. Crucially, most are **already
parameterized** — they just read a global value instead of a per-plan one:

1. **Throughput** — `RATE_LIMIT_RPS`, `TENANT_RATE_LIMIT_RPS` (per-tenant, default 0/off).
2. **AI reasoning** — feature on/off (force deterministic) + `…_MONTHLY_SPEND_LIMIT_CENTS` budget + BYO-model.
3. **Knowledge graph** — RDF/SPARQL via `FUSEKI_URL` (today a deployment-wide switch).
4. **Identity/security** — API-key vs OIDC SSO vs multi-region; PII encryption.
5. **Durability/DR** — RPO/RTO/restore-drill/retention targets (`TENANT_BACKUP_*`).
6. **Integration** — webhooks; (Kafka = future).
7. **Capacity** — seats (memberships), problems/claims volume *(no counter exists yet — see §6)*.
8. **Support/SLA** — human, not code.

## 4. Proposed tier matrix (PROPOSAL — product decision)

Four tiers. `●` included · `○` not included · value = the dial setting. These
numbers are **illustrative placeholders** to be set by product/finance.

| Capability / dial | **Free** | **Pro** | **Team** | **Enterprise** |
|---|---|---|---|---|
| Core CRUD + FRAME workflows | ● | ● | ● | ● |
| Deterministic extraction/inference | ● | ● | ● | ● |
| Hash + semantic dedup + review queue | ● | ● | ● | ● |
| Dossier / frontier / claim lifecycle | ● | ● | ● | ● |
| Academic paper import/export | ○ | ● | ● | ● |
| **External LLM reasoning** | ○ (deterministic only) | ● budget-capped | ● higher | ● negotiated |
| Monthly external-reasoning budget | $0 | e.g. $50 | e.g. $250 | custom |
| Bring-your-own-model (`tenant_model_configs`) | ○ | ○ | ● | ● |
| **RDF/SPARQL knowledge graph** | ○ | ○ | ● | ● |
| Bibliographic import (ArXiv/PubMed) | ○ | ● | ● | ● |
| Webhooks | ○ | ● | ● | ● |
| Auth: API-key | ● | ● | ● | ● |
| Auth: OIDC SSO | ○ | ○ | ● | ● |
| Multi-region issuers | ○ | ○ | ○ | ● |
| Seats (memberships) | e.g. 2 | e.g. 10 | e.g. 50 | custom |
| Request rate (RPS/tenant) | low | medium | high | custom |
| Backup RPO / RTO | best-effort | standard | tightened | custom SLA |
| Tenant deletion certificate | ● | ● | ● | ● |
| Usage analytics export | ○ | basic | ● | ● |
| Priority support / SLA | ○ | ○ | ● | ● |

**Recommended packaging logic:** Free is a *complete* deterministic product
(no external spend, no graph) so it can't generate surprise AI bills. The Free→Pro
jump is **"turn on the LLM"** (the strongest, most natural upsell given the
deterministic-first architecture). Pro→Team is **"turn on the knowledge graph +
SSO + BYO-model"** (the platform/governance jump). Team→Enterprise is
**negotiated limits, DR SLA, multi-region** — bespoke, contract-driven.

## 5. Reality check — current enforcement state (honest)

**None of §4 is enforced today.** Specifically:
- `tenants.plan` is stored & indexed (`schema.ts` `tenants.plan`) but **no code reads it**.
- `specforge.profile` (`package.json`) is **never read** at runtime; the README profile matrix is aspirational.
- Limits are **global env vars**, not per-tenant/per-plan: one `RATE_LIMIT_RPS`, one spend cap, one set of backup targets for the whole deployment.
- The only genuinely per-tenant dials are `tenant_model_configs` (table) and the (off-by-default) `TENANT_RATE_LIMIT_RPS`.
- RDF/SPARQL and external reasoning are **deployment-wide** switches (`FUSEKI_URL`, `CANONICAL_EXTRACTOR_URL`), so they cannot currently differ between two tenants on the same instance.

So tiering requires building two things, below.

## 6. To build later (1) — Plan→Entitlement policy layer

The dials exist; what's missing is a **per-plan resolution + enforcement** layer.
Design sketch (mirrors the existing recovery-policy "effective = default ⊕
override" pattern and the existing `authorize()` RBAC gate):

**6.1 Entitlement definition (declarative, versioned).** A static map
`plan → Entitlements`, where `Entitlements = { features: Record<FeatureKey, boolean>, limits: Record<LimitKey, number>, sla: {...} }`. Lives in code (typed, testable), e.g. `src/application/entitlements/plans.ts`. `FeatureKey` ∈ {`externalReasoning`, `rdfSparql`, `byoModel`, `oidcSso`, `webhooks`, `paperImport`, `bibliographicImport`, …}. `LimitKey` ∈ {`rps`, `monthlyExternalSpendCents`, `seats`, `maxProblems`, …}.

**6.2 Per-tenant overrides (negotiated deals).** New table
`tenant_entitlement_overrides { tenant_id PK→tenants, features jsonb, limits jsonb, updated_by, updated_at }`. **Effective entitlements = plan defaults ⊕ tenant override**, resolved once per request and cached on `req` (same shape as `recoveryPolicyForTenant`'s merge).

**6.3 Enforcement points (where each dial is read).** A single helper pair —
`requireFeature(req, key)` (→ `Errors.forbidden`/`ER:FBD` or a dedicated
`ER:PLAN`) and `getLimit(req, key)` — invoked at:
| Dial | Enforcement site (today reads a global) |
|---|---|
| `rps` | `middleware/rateLimit.ts` `rateLimit()` (replace `RUNTIME_CONFIG.tenantRateLimitRps` with `getLimit(req,'rps')`) |
| `monthlyExternalSpendCents` | `reasoning/routes.ts` `enforceExternalReasoningSpendLimit()` (replace global cap) |
| `externalReasoning` / `byoModel` | `reasoning/routes.ts` config resolution (gate before external call) |
| `rdfSparql` | `rdf/triplestore-routes.ts` (gate in addition to `FUSEKI_URL`) |
| `oidcSso` | `middleware/auth.ts` (which schemes a tenant may use) |
| `seats` | membership-add endpoint (the §D endpoint in the admin spec) |
| `maxProblems` | `CreateProblem` path (needs a counter — see 6.4) |
| `paperImport`/`bibliographicImport`/`webhooks` | the respective route entry |

**6.4 New counters required.** Volume limits (`seats`, `maxProblems`,
`maxClaims`) have **no counter today**. Either (a) cheap `COUNT(*) WHERE tenant_id`
at the enforcement point (indexes exist), or (b) a `tenant_counters` rollup
maintained transactionally. Decide per dial; document the choice.

**6.5 Make per-tenant what is global.** RDF/SPARQL and external-reasoning are
deployment-wide switches. To differ per tenant on shared infra, the feature gate
must move from "is `FUSEKI_URL` set" to "does this tenant's entitlement include
`rdfSparql` **and** is the dependency configured." Same for the LLM URL.

**6.6 Failure mode (mandatory).** Entitlement resolution **fails closed** for
paid features (default deny) and **fails open** only for always-included
capabilities. Spend/seat enforcement is a **hard** stop (like the existing spend
cap → 429); soft dials (rps) may shape rather than reject. Every denial returns
problem+json with the plan/feature in `detail` so the panel can prompt an upgrade.

**6.7 Plan changes & metering.** Plan transitions emit an audit event
(`TenantPlanChanged`) via the outbox; the existing usage events
(`ApiCallUsageRecorded`, `ReasoningExternalUsageRecorded`) already provide the
metering substrate for overage/billing (durable rollup is the open item from the
admin-control-plane spec §E).

## 7. To build later (2) — Feature-toggle capability

Tiering (commercial, stable, per-tenant) and **operational toggles** (kill
switches, gradual rollout, A/B, incident mitigation — dynamic, per-deploy or
per-tenant) are *different concerns* and should not be conflated. Proposed:

**7.1 One resolver, layered providers.** A `flags.get(key, ctx)` interface where
`ctx = { tenantId, plan, role }`, resolved through an ordered provider chain,
first match wins:
1. **Operational override** (kill-switch / incident) — highest precedence, dynamic.
2. **Per-tenant entitlement override** (§6.2).
3. **Plan entitlement** (§6.1).
4. **Static default** (safe baseline).

**7.2 Flag taxonomy.** Each flag declares `{ key, type: boolean|quota|enum, scope: global|plan|tenant, default, owner }`. *Entitlement* flags (paid features/limits) come from §6; *operational* flags (e.g. `disable_external_reasoning_globally`, `rollout_new_extractor_pct`) are separate and short-lived.

**7.3 Backing store.** Start with **static config + the §6 tables** (no new infra
— covers 90% of tiering). Add a dynamic store (DB-backed `feature_flags` table,
or an external flag service) **only** when operational kill-switches / percentage
rollouts are actually needed. Avoid premature adoption of a heavyweight flag SaaS.

**7.4 Safety & auditability.** Flags must **fail safe** (paid → deny, kill-switch
→ platform-protective default), be **observable** (every evaluation traceable;
emit a metric per flag), and **auditable** (operational override changes logged
with actor + reason). A stale or missing flag must never silently enable a paid
or unsafe path — same posture as PALS's Law for LLM output.

**7.5 Relationship to the unused `profile`.** Either delete the aspirational
`specforge.profile` matrix or re-found it on §7's resolver so the README stops
describing behavior that doesn't exist (tracked separately; the doc-hygiene audit
already flagged the stale references).

## 8. Open product decisions (need an owner before build)

1. **Tier count & names** — is 4 right? Is there a usage-based/credits model instead of fixed tiers for AI spend?
2. **Numbers** — the placeholders in §4 (seats, RPS, budgets, RPO/RTO) are unset.
3. **Shared-infra vs isolated** — can two tenants on one deployment really have different `rdfSparql`/LLM entitlements, or is the knowledge graph an isolated/Enterprise-only deployment? (Affects 6.5 heavily.)
4. **DR as a product tier** — promoting backup targets from *advisory* (today) to *enforced* requires real differentiated DR ops; see the admin-control-plane spec §F. ADR needed before "Enterprise SLA" is sellable.
5. **Counters** — exact-count vs rollup for `seats`/`maxProblems` (6.4).
6. **Metering→billing** — the durable usage rollup (admin spec §E) is the prerequisite for overage billing.

---

### Companion specs
- Admin control-plane endpoints (tenant CRUD, keys, memberships, usage rollup, recovery): `docs/architecture/admin-control-plane-api-spec.md`
- SaaS isolation/RLS model: `docs/architecture/saas-readiness-architecture.md`

> **One-line summary:** the product is feature-rich and already metered; tiering
> is blocked not by missing features but by a missing **entitlement layer** (§6)
> and **toggle resolver** (§7). The deterministic-first design makes "turn on the
> LLM / the knowledge graph" the natural paid seams.
