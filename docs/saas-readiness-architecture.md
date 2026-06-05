---
title: FRAME Backend — SaaS Operation Readiness (Architecture & Change Plan)
author: Claude (Anthropic), under the system-architect skill
date: 2026-06-05
disclaimer: |
  Nothing in this document should be taken for granted. Any statement,
  premise, or citation not backed by a verifiable reference or a real
  logical definition may be invalid, erroneous, or a hallucination.
  References are cited in good faith; the reader is expected to verify
  them independently. Code claims were checked against the repository at
  authoring time and may drift.
status: proposal
---

# FRAME Backend — SaaS Operation Readiness

> **Scope (ISO/IEC/IEEE 42010 views).** This document spans the **data**,
> **deployment**, **security**, and **operations** views. It is an architectural
> deliverable — constraints, models, decisions, and trade-offs — **not** an
> implementation. Where it prescribes code, that is a hand-off, not done work.
> Frontend is out of scope (see `product-definition-frame-frontend.md`).

## 0. The one-sentence finding

The backend is **tenant-aware at the request envelope but single-tenant at the
data plane**: authentication carries a tenant claim and the idempotency/eventing
tables are tenant-scoped, **but the domain tables (`problems`, `claims`, `facts`,
…) have no tenant column and the CRUD layer does not filter by tenant.** Becoming
a SaaS is therefore not a feature; it is a **plane split** (introduce a control
plane) plus a **data-isolation retrofit** (partition the application plane).
Everything else (metering, quotas, lifecycle, ops hardening) hangs off those two.

---

## 1. Stakeholders & concerns

| Stakeholder | Primary concern | Is it defended today? |
|---|---|---|
| **Tenant (customer org)** | My data is isolated, available, deletable on exit | ❌ no data-plane isolation |
| **End user (researcher)** | Auth, role-appropriate access, latency | ⚠️ auth + RBAC exist; not tenant-scoped roles |
| **Platform operator** | Onboard/suspend tenants, observe per-tenant health, cap blast radius | ❌ no control plane; metrics not per-tenant |
| **Business owner** | Meter usage, enforce plan limits, bill, protect gross margin | ❌ no metering/quota/billing model |
| **Security / compliance** | Tenant isolation proof, PII encryption, audit, data residency, prompt-injection containment | ⚠️ partial (RBAC, log redaction); ❌ isolation, encryption-at-rest |
| **Safety / eval owner (AI)** | Per-tenant cost ceilings, eval of stochastic extract/infer, injection blast radius | ❌ external model hooks unmetered, unbounded |

> A concern with no stakeholder is undefended. **Tenant isolation currently has
> no enforcing mechanism** — the gravest gap, because it is a correctness/security
> property, not a feature.

---

## 2. Quality attributes in tension

SaaS is a negotiation between attributes, not a checklist. The dominant tensions:

- **Isolation ↔ cost/operability.** Strong isolation (DB-per-tenant) maximizes
  blast-radius containment and per-tenant tunability but multiplies operational
  surface and cost. Pooled (shared) isolation is cheap and simple but makes a
  single bug a cross-tenant data-leak.
- **Modifiability ↔ time-to-market.** A retrofit of tenant scope across the
  tenant-owned tables (§4.1) + a control plane is large; shipping "good enough"
  isolation fast risks a design
  that cannot serve enterprise (data-residency, BYO-key) tiers later.
- **Availability ↔ consistency (CAP/PACELC).** A shared Postgres is CP-leaning
  and simple; multi-region active-active trades consistency for availability and
  is almost certainly premature.
- **Noisy-neighbor fairness ↔ throughput.** Per-tenant quotas/rate-limits protect
  tenants from each other at the cost of raw throughput for a heavy tenant.

---

## 3. Current architecture (as built)

```mermaid
flowchart TB
  subgraph Edge["Request pipeline (per handler)"]
    A[authenticate JWKS/bearer] --> R[rateLimit per-principal]
    R --> T["attachTenant — tenant CLAIM only"]
    T --> I[idempotency tenant-scoped]
    I --> Z[Zod validate] --> AZ[authorize RBAC roles]
  end
  subgraph App["Application plane (FRAME domain)"]
    CRUD[uniform CRUD factory] --> DOM[dedup / semantic / reasoning / evaluation / import]
  end
  subgraph Data["Data plane — SINGLE TENANT"]
    PG[(PostgreSQL — NO tenant_id on domain tables)]
    FUS[(Fuseki triple store — named graph per problem)]
    OBX[(outbox / webhooks — tenant_id present)]
  end
  AZ --> CRUD --> PG
  DOM --> FUS
  DOM --> OBX
  classDef gap fill:#fdd,stroke:#c00;
  class PG,FUS gap;
```

**Layers that exist and are sound:** request pipeline (auth, rate-limit, OCC via
`If-Match`, idempotency, RFC 9457 problem+json), uniform CRUD over Drizzle/PG,
the FRAME domain (Phases 0–4), Fuseki as a config-gated triple store, a
transactional outbox + webhook relay, Prometheus `/metrics`, `/healthz`/`/readyz`,
PII **log** redaction (`piiRegistry`), and an environment **profile** system
(`mvp` / `production` / `event_driven`) gating middleware.

**The single-tenant truth (verified in code):**
- `attachTenant` reads `auth.tenantId` and **defaults to `"problem_studio-single-tenant"`**.
- `enforceTenant(rowTenant, ctx)` is defined **but unused on domain rows** — they
  have no tenant column to compare.
- Domain tables carry **no** `tenant_id`; the generic CRUD `list/get/update/delete`
  filter by `id` only — **any authenticated principal can read/modify any row.**

---

## 4. Target SaaS architecture (the plane split)

The industry-standard SaaS shape (AWS SaaS terminology — *control plane* vs
*application plane*; verify against AWS SaaS Lens) maps cleanly here:

```mermaid
flowchart TB
  subgraph CP["CONTROL PLANE (new)"]
    ID[Identity & tenant onboarding] 
    ADM[Tenant admin: provision / suspend / offboard]
    MET[Metering & usage events]
    BIL[Plans / quotas / billing integration]
    CFG[Per-tenant config & secrets BYO-key]
  end
  subgraph AP["APPLICATION PLANE (retrofit)"]
    direction TB
    TCTX["Tenant context — REQUIRED, no default"] --> GUARD["tenant guard in CRUD + RLS"]
    GUARD --> DOM2[FRAME domain Phases 0-4]
    DOM2 --> PG2[(PostgreSQL — tenant_id on every owned table + RLS)]
    DOM2 --> FUS2[(Fuseki — tenant-namespaced graphs)]
    DOM2 --> OBX2[(outbox → usage + domain events)]
  end
  CP -.provisions / meters / limits.-> AP
  OBX2 -.usage events.-> MET
```

The change is **three layers**:

1. **Control plane (net-new).** Tenant/identity/plan/usage data model + admin API
   + onboarding & offboarding workflows. Today this layer is absent.
2. **Tenant-context layer (harden existing).** Make tenant context **mandatory**
   (remove the single-tenant default), and **enforce** it in the data path.
3. **Data plane (retrofit).** A tenant scope on every tenant-owned table
   (see §4.1 for *which* tables and *how*); a query-layer guard in the CRUD factory
   **and** Postgres Row-Level Security as defense-in-depth; tenant-namespaced
   Fuseki graphs.

### 4.1 Data-tenancy taxonomy (verified)

The retrofit is **not** "`tenant_id` on all 45 tables." The schema already has a
natural aggregate root. Four classes (counts verified against the schema at
authoring time):

| Class | Examples | Count | How it gets a tenant |
|---|---|---|---|
| **Tenant root** | `problems` (+ kept-alongside `studios`/`sessions`/`questions`/`sources`/`problem_fragments`, which use a camelCase `problemId`) | few | `tenant_id` **stored directly** (FK → `tenants`) |
| **Problem-scoped** | `claims`, `facts`, `evidence`, `citations`, `quotations`, `findings`, `limitations`, equivalences, ontology/reasoning rows… | **26** (via `problem_id`) | inherit tenant via `problem_id`; **denormalize** `tenant_id` (stamped at insert) for RLS |
| **Parent-scoped** | `verifications`/`disputes`/`claim_resolutions`/`claim_audit_log` → `claims`; `fact_relationships` → `facts`; `deduplication_results` → source row; `clause_status_updates` → `clause` | several | 2-hop FK to the root; also denormalize `tenant_id` |
| **Unscoped — needs a decision** | **`agents`**, **`works`** | 2 | *no* `problem_id` today → **explicitly choose** shared-reference vs tenant-owned (see SAAS-1) |

**Why denormalize `tenant_id` rather than RLS-by-join:** an RLS policy that joins
to `problems` to find the tenant is both slower (a join per row check) and harder
to get right for parent-scoped tables (2-hop). Storing `tenant_id` on every
tenant-owned row makes every RLS policy the same trivial predicate
(`tenant_id = current_setting('app.tenant_id')`) and keeps it index-friendly.
The cost is a write-time invariant: `tenant_id` must be stamped from the parent on
insert (enforce with a `CHECK`/trigger or the CRUD factory).

**`agents` / `works` are the genuine modeling choice.** `agents` (human + AI
asserters) is almost certainly **tenant-owned** (a tenant's people/models).
`works` (bibliographic records) can be either a **shared global corpus**
(de-duplicated across tenants, read-mostly — attractive, but then a tenant's
import patterns leak via existence) or **tenant-owned** (clean isolation, some
duplication). **Recommendation: tenant-own both now** (clean isolation, simplest
RLS); promote `works` to an opt-in shared corpus later if a product reason appears.

---

## 5. Gap analysis (per SaaS capability)

| Capability | State | Gap → change required | Severity |
|---|---|---|---|
| **Tenant data isolation** | none at data plane | denormalized `tenant_id` per §4.1 + per-request tenant-bound txn (`SET LOCAL`) + **RLS as the boundary** (CRUD guard = early-deny only) | **Critical** |
| **Tenant lifecycle** | none | `tenants` table; provision/suspend/offboard (incl. hard-delete for erasure) | **Critical** |
| **Identity** | JWKS bearer; tenant claim | tenant↔user model, API keys, optional SSO/OIDC per tenant | High |
| **Authorization** | global RBAC roles | tenant-scoped roles + resource-level authz (row tenant == ctx tenant) | High |
| **Metering** | request `/metrics` only | per-tenant usage events (API calls, dedup/SPARQL ops, **LLM tokens/cost**, storage) | High |
| **Quotas / rate limits** | per-principal RPS | per-tenant quotas + plan-tier limits (noisy-neighbor) | High |
| **PII / compliance** | log redaction | encryption-at-rest, per-tenant deletion, audit trail, residency policy | High |
| **Triple-store isolation** | named graph per problem | tenant-prefixed graph IRIs + SPARQL scoping; or dataset-per-tenant tier | Medium |
| **Migrations / release** | drizzle chain (2 drift bugs seen) | expand/contract, zero-downtime discipline, snapshot hygiene | Medium |
| **Per-tenant observability** | global Prometheus | tenant label on metrics/traces/logs; per-tenant SLOs | Medium |
| **Secrets / BYO model keys** | env-global `OWL_REASONER_URL` etc. | per-tenant secret store; cost attribution; tenancy of external calls | Medium |
| **Backup / DR** | unspecified | PITR, RPO/RTO targets, restore drills | Medium |

---

## 6. Quality-attribute scenarios (SEI template)

**QAS-1 — Tenant isolation (security/correctness).**
```
Source:   an authenticated user of tenant A
Stimulus: GET/PATCH/DELETE a resource id owned by tenant B
Environment: normal operation, valid token
Artifact: CRUD data path (factory + Postgres)
Response: request denied; no tenant-B data returned or mutated; attempt audited
Response measure: with ≥2 tenants seeded with rows of EVERY resource type, 0
                  cross-tenant reads/writes across all types — asserted with the
                  app-layer guard DISABLED (proving RLS, not the guard, isolates);
                  plus a concurrency "pool-bleed" probe (interleaved 2-tenant
                  requests on one pool) showing no app.tenant_id carry-over
```

**QAS-2 — Tenant onboarding (operability).**
```
Source:   platform operator (or self-serve signup)
Stimulus: provision a new tenant
Environment: normal
Artifact: control plane
Response: tenant becomes usable (identity, default quotas, isolated data scope)
Response measure: < T minutes, fully automated, no schema migration, no redeploy
                  (T to be set by the business; today: not possible)
```

**QAS-3 — Noisy neighbor (availability/fairness).**
```
Source:   one tenant
Stimulus: sustained burst (e.g. bulk import / SPARQL fan-out / LLM extract loop)
Environment: peak
Artifact: rate-limit + quota layer; DB connection pool; Fuseki
Response: that tenant is throttled to its plan limit; other tenants' p99 unaffected
Response measure: other tenants' p99 latency degrades < X%; offender gets 429 + Retry-After
```

**QAS-4 — Tenant offboarding / erasure (compliance).**
```
Source:   tenant exit or erasure request (e.g. GDPR Art. 17 — verify applicability)
Stimulus: delete all tenant data
Environment: normal
Artifact: data plane (PG + Fuseki + outbox + backups)
Response: all tenant rows + named graphs + derived artifacts removed/anonymized
Response measure: verifiable zero residual rows for tenant_id; documented backup
                  expiry window; certificate of deletion emitted
```

---

## 7. Architecture Decision Records

> **Numbering.** Document-scoped decisions, labelled `SAAS-1…SAAS-4` to avoid
> collision with the repository ADR registry under [`docs/adr/`](./adr/)
> (`ADR-0001` = error envelope, `ADR-0002` = operator ownership).

### SAAS-1: Tenant isolation model

- Status: proposed
- Date: 2026-06-05

**Context.** Domain data has no tenant partition; the CRUD path filters by `id`
only. We must introduce isolation. Quality attributes in tension: **isolation**
(security) vs **cost/operability** vs **time-to-market**. The existing shape —
one shared Postgres, a generic CRUD factory, a tenant claim already on the
request, `tenant_id` already on `idempotency_keys` — strongly biases the cheapest
*correct* option.

**Options considered** (AWS SaaS terminology — *silo / pool / bridge*; verify):
- **A — Pool (shared schema, `tenant_id` column + RLS).** Pros: minimal infra,
  reuses the generic CRUD, one migration path, cheapest per-tenant. Cons: a query
  bug is a cross-tenant leak (mitigated by RLS as a second wall); per-tenant tuning
  limited; "noisy neighbor" is real. Cost: denormalize `tenant_id` across the
  tenant-owned tables (§4.1) + a per-table RLS policy + a per-request tenant-bound
  transaction wrapper.
- **B — Silo (database/schema per tenant).** Pros: strongest blast-radius
  containment; per-tenant backup/restore/residency; trivial erasure (drop DB).
  Cons: provisioning + migration fan-out across N databases; connection-pool
  pressure; far higher operate cost. Best reserved for an **enterprise tier**.
- **C — Bridge (pooled by default, silo for enterprise).** Pros: serves both
  segments; isolates the highest-paying/most-regulated tenants. Cons: two code
  paths to maintain; routing logic in the data layer.

**Decision.** **Adopt A (Pool) now; design the data-access layer so C (Bridge) is
reachable later without a rewrite.** Concretely:
- A non-null **`tenant_id text` (FK → `tenants.id`) denormalized onto every
  tenant-owned table** (per the §4.1 taxonomy — root, problem-scoped, parent-scoped;
  `agents`/`works` decided per §4.1), stamped from the parent at insert.
- **Postgres RLS is the actual isolation boundary**, not the app guard. This is the
  load-bearing point: the CRUD factory is only one of *many* query paths — the
  domain modules (`semantic-dedup`, `reasoning`, `rdf/export`, `generativeness`,
  `brief`, `metrics`, `import`) query `db` **directly** and would bypass any
  CRUD-only `WHERE tenant_id` guard. A per-table RLS policy
  (`USING (tenant_id = current_setting('app.tenant_id')::text)`) catches all of
  them. The CRUD `WHERE tenant_id` filter is kept as an **early-deny convenience**,
  not the security control.
- **Tenant binding must be per-request-transaction, not per-connection.** With the
  shared `pg` pool, a session-level `SET app.tenant_id` **leaks across pooled
  connections** (tenant bleed). Bind with **`SET LOCAL app.tenant_id = $1` inside a
  transaction that wraps the request's DB work**, so the setting dies with the txn.
- **The app must connect as a NON-owner DB role, and tables need `FORCE ROW LEVEL
  SECURITY`.** *(Web-validated, AWS RLS guidance — see References.)* By default a
  table **owner bypasses RLS**; if the app connects as the role that owns the
  schema, the policies are silently inert. So: a dedicated least-privilege app role
  + `ALTER TABLE … FORCE ROW LEVEL SECURITY` on every tenant-owned table. Also
  confirm the connection pooler does not share session state across tenants
  (`SET LOCAL`-in-transaction handles this; AWS explicitly flags pgBouncer).
- **Index for RLS: `tenant_id` must be the *leading* column of the relevant
  composite indexes.** *(Web-reported — ricofritzsche / permit.io; verify.)* The
  RLS predicate runs on every row touched; without a `tenant_id`-leading index it
  is reported to be ~2 orders of magnitude slower. The policy check itself is cheap
  — missing indexes are the bottleneck.
- Route tenant→datasource through a single resolver (today: always the shared pool)
  so a Silo tier is additive.

**Consequences.**
- Positive: cheapest correct isolation; RLS is a proof-grade boundary that covers
  the direct-`db` modules a guard would miss (QAS-1 testable with the guard *off*).
- Negative: an additive migration across the tenant-owned tables (~30+, per §4.1)
  + one RLS policy each; **every request's DB work must run in a tenant-bound
  transaction** (a cross-cutting change to the `db` access pattern, not just the
  CRUD factory); the `tenant_id`-stamp-from-parent invariant must be enforced.
- Neutral: `enforceTenant()` finally has rows to enforce against; the single-tenant
  default in `attachTenant` must be **removed** (fail closed). **Admin cross-tenant
  access via an explicit *permissive* RLS policy, NOT `BYPASSRLS`** — *(revised from
  an earlier draft of this ADR on web-validated grounds: permit.io / oneuptime;
  verify.)* `BYPASSRLS` disables **all** policies for that role, so a single bug
  routes through it as a total cross-tenant leak and it cannot be row-audited. An
  explicit policy (e.g. `USING (tenant_id = current_setting('app.tenant_id')
  OR current_setting('app.role', true) = 'ops_admin')`) keeps RLS engaged and the
  override visible. Reserve `BYPASSRLS` for break-glass / migration roles only.

**Compliance / verification.** QAS-1: seed ≥2 tenants with rows of every type;
with the **app-layer guard disabled**, assert 0 cross-tenant reads/writes across
all resource types (proves RLS, not the guard, isolates). Add a **pool-bleed test**:
interleave requests from two tenants on the same pool under concurrency and assert
no `app.tenant_id` carry-over. Revisit if enterprise tenants demand physical
isolation/residency → trigger the Bridge path.

---

### SAAS-2: Control plane — identity, tenancy lifecycle, authorization

- Status: proposed
- Date: 2026-06-05

**Context.** There is no `tenants`/`users` model and no onboarding. Roles are
global, not tenant-scoped.

**Options considered.**
- **A — Build a minimal first-party control plane** (`tenants`, `users`,
  `memberships(role)`, `api_keys`) + admin API. Pros: full control, no vendor lock.
  Cons: build + maintain identity (a notorious foot-gun).
- **B — Delegate identity to an external IdP** (OIDC — Auth0/Cognito/Keycloak;
  verify) and keep only `tenants` + `memberships` first-party. Pros: offloads the
  riskiest part (credentials, SSO, MFA); JWKS auth already present. Cons: vendor
  dependency; mapping IdP orgs↔tenants.
- **C — Defer; keep the tenant claim, add only `tenants` + RLS.** Pros: fastest.
  Cons: no user management, no self-serve onboarding — not really SaaS.

**Decision.** **B** — delegate authentication to an OIDC IdP (the JWKS verifier
already supports this), keep **`tenants`, `memberships(tenant_id, user_id, role)`,
`api_keys`** first-party, and make **roles tenant-scoped** (a user is `admin` *in
a tenant*, not globally). Authorization becomes two-factor: (1) RBAC op check
(exists), (2) **row tenant == context tenant** (new, via SAAS-1).

**Consequences.** Positive: avoids reinventing credential security; clean
tenant↔user model. Negative: IdP integration + token→tenant→role mapping; an
`ops_admin` super-tenant path must be carefully gated (it already exists in
`attachTenant.isAdmin`). Verification: no endpoint resolves a role without a
tenant; admin override is audited.

---

### SAAS-3: Metering, quotas, and AI-cost attribution

- Status: proposed
- Date: 2026-06-05

**Context.** Billing and noisy-neighbor protection need per-tenant usage. The
**transactional outbox already exists and its `events_outbox` table already
carries `tenant_id`** (verified) — so the carrier for tenant-tagged usage events
is largely in place. LLM/reasoner calls (`OWL_REASONER_URL`,
`CANONICAL_EXTRACTOR_URL`) are **unmetered and unbounded** — a per-tenant cost and
abuse risk.

**Options considered.**
- **A — Emit usage events to the existing outbox**, aggregate async into a
  per-tenant usage store; enforce quotas at request time from a cached counter.
  Pros: reuses durable eventing; decouples metering from the hot path. Cons:
  eventual consistency in counters (a tenant can slightly overshoot).
- **B — Synchronous metering in the request path** (increment a counter per call).
  Pros: hard limits. Cons: write amplification + latency on every request; a
  metering outage blocks the API.

**Decision.** **A for billing/analytics (async via outbox), with a thin
synchronous guard for hard ceilings** (token-bucket per tenant for RPS, and a
hard stop on LLM spend per tenant per period). Meter at minimum: API calls,
dedup/SPARQL operations, storage (row/graph counts), and **external model
tokens/cost** tagged by tenant. Web-validated refinements (see References):

- **Put the synchronous guard in an LLM-gateway chokepoint.** Route every external
  extract/infer call through one component that does auth + routing + metering +
  budget enforcement *before* the provider call. *(DEV/Bifrost: a single
  enforcement point; "budgets validated before consumption.")* The codebase's
  `OWL_REASONER_URL`/`CANONICAL_EXTRACTOR_URL` hooks should resolve **through** this
  gateway, not be called directly.
- **Hierarchical budgets, checked in-memory on the hot path.** Tenant → (team) →
  API-key → provider, each tier with its own request- and token-count ceiling; use
  atomic in-memory counters, **no DB query per request**. *(Bifrost reports ~11µs
  mean overhead at 5,000 RPS with in-memory atomic counters — verify; the principle
  is: never put a DB round-trip on the LLM hot path.)*
- **Quota tiers + graceful degradation, not a cliff.** *(Web-reported —
  softwareseni / pluralsight; verify.)* Model three tiers — **guaranteed** (always
  available), **burst** (when headroom exists), **hard cap** (absolute). Near the
  cap, degrade gracefully: route to a cheaper model (~80% of cap), serve cached
  responses for read-heavy queries, and only then return `429` with **upgrade
  context + a `reset_at` timestamp** (Bifrost includes `reset_at` in the error).
  This composes with the existing PALS posture: the deterministic local
  reasoner/extractor is the natural cheap-tier / degraded fallback.

**Consequences.** Positive: billing-grade data without hot-path coupling; LLM
spend is bounded (closes a real abuse vector). Negative: counter cache + reconcile
job; slight overshoot tolerance must be a stated business parameter. Verification:
QAS-3 (noisy neighbor) holds; per-tenant cost report reconciles with provider
invoices within a stated tolerance.

---

### SAAS-4: Triple-store (Fuseki) tenant isolation

- Status: proposed
- Date: 2026-06-05

**Context.** The RDF mirror stores **one named graph per problem**
(`https://frame.local/problem/{id}`). A SPARQL query (`POST /sparql`) runs against
the dataset and is **not tenant-scoped** — a tenant could query across graphs.

**Options considered.**
- **A — Tenant-prefixed graph IRIs + query rewriting / `FROM NAMED` restriction**
  on a shared Fuseki dataset. Pros: reuses one dataset; cheap. Cons: SPARQL is
  expressive — safely constraining arbitrary queries to a tenant's graphs is
  non-trivial (injection-like risk); needs a vetted query gateway.
- **B — Dataset-per-tenant in Fuseki.** Pros: clean isolation, mirrors a silo.
  Cons: dataset provisioning + more Fuseki memory/admin.
- **C — Disable raw `/sparql` for tenants; expose only curated, parameterized
  queries** server-side (the closure/dedup queries), each tenant-scoped in code.

**Decision.** **C now, B for the enterprise tier.** Raw arbitrary SPARQL is a
tenant-isolation and DoS hazard; expose only the **parameterized, server-scoped**
queries the product needs (Q1–Q4, closure), each restricted to the caller's
problem/tenant graphs. Offer **dataset-per-tenant** as part of the Bridge tier.

**Consequences.** Positive: removes the arbitrary-query isolation hole; bounds
SPARQL cost. Negative: loses the "advanced users run SPARQL" feature for pooled
tenants (re-add safely later behind a gateway). Verification: no endpoint forwards
unconstrained tenant-supplied SPARQL to a shared dataset.

---

## 8. AI-agent dimension under SaaS

The stochastic components change three things *in degree* and one *in kind* for
multi-tenant operation:

- **Cost & latency become per-tenant economics (in degree).** External
  extract/infer calls must be **metered and capped per tenant** (SAAS-3) and
  **routed** (cheap deterministic path first; the local `localOwlReason` /
  deterministic extractor are already the fallback — keep them the default and
  make the external model opt-in per plan).
- **Prompt-injection blast radius is now cross-tenant-relevant (in kind).** The
  extractor/reasoner ingest untrusted text. Today the **advisory, human-gated**
  design (candidates/inferences are `pending`, never auto-applied — verified) is
  the right containment: a successful injection can at worst propose a bad triple
  that a human must accept. **Preserve this invariant as a tenancy control** —
  never let an external model's output auto-mutate a tenant's claims/facts.
- **Per-tenant model config / BYO-key.** `OWL_REASONER_URL` /
  `CANONICAL_EXTRACTOR_URL` are global env today; SaaS needs them **per-tenant**
  (a tenant's key, endpoint, and spend) via the control-plane secret store
  (SAAS-2/SAAS-3).
- **Eval harness as a per-tenant artifact.** Extraction/inference quality must be
  measurable per tenant (acceptance/rejection rates already flow through the
  review tables and the new `/metrics` endpoint — extend with tenant labels).

---

## 9. Trade-off matrix — tenancy model (summary)

| Attribute (measure) | A: Pool (chosen) | B: Silo | C: Bridge |
|---|---|---|---|
| Isolation (cross-tenant leak risk) | Medium (RLS = 2nd wall) | Highest | Highest for enterprise |
| Time-to-market | **Fastest** | Slow | Slow |
| Per-tenant operate cost | **Lowest** | Highest | Mixed |
| Noisy-neighbor control | Quotas needed | Natural | Mixed |
| Data residency / BYO-DB | Hard | **Native** | Per-tier |
| Erasure simplicity | Delete-by-tenant_id | **Drop DB** | Per-tier |
| Migration fan-out | 1 path | N paths | 1 + N |
| **TCO (build+operate+change)** | **Low now, re-add SPARQL later** | High | Highest, most flexible |

---

## 10. Change roadmap (sequenced by dependency, not date)

Each step is independently shippable and keeps the suite green (the house style).

1. **Tenant context hardening (S).** Make tenant context mandatory; remove the
   `"...single-tenant"` default → fail closed. No data change yet; gates everything.
2. **Control-plane data model (M).** `tenants`, `memberships(role)`, `api_keys`;
   IdP (OIDC) integration; tenant-scoped roles (SAAS-2).
3. **Data-plane isolation (L).** Denormalized `tenant_id` on every tenant-owned
   table (expand/contract migration; `agents`/`works` decision per §4.1); wrap each
   request's DB work in a **tenant-bound transaction** (`SET LOCAL app.tenant_id`);
   **Postgres RLS** policy per table (the boundary); CRUD guard as early-deny;
   `BYPASSRLS` admin role; QAS-1 + pool-bleed suite (SAAS-1). *Highest-risk,
   highest-value; touches the shared `db` access pattern, not just the CRUD factory.*
4. **Fuseki isolation (M).** Replace raw `/sparql` with parameterized, tenant-scoped
   queries; tenant-prefixed graph IRIs (SAAS-4).
5. **Metering & quotas (M).** Usage events via the outbox; per-tenant token-bucket;
   **LLM spend ceiling per tenant** (SAAS-3).
6. **Compliance & ops (M).** Encryption-at-rest for PII columns; tenant
   offboarding/erasure (QAS-4); per-tenant observability labels; backup/DR targets;
   migration snapshot hygiene (we hit drift twice — make `db:generate` idempotency
   a CI check).

Steps 1→3 are the critical path: **without them the product is not multi-tenant,
regardless of how much of 4–6 is done.**

---

## 11. Economics note (the architect is not a hermit)

Translate before committing. The Pool decision (SAAS-1) is chosen precisely
because it adds isolation at **near-zero marginal infra cost** (one shared
Postgres + RLS) — the spend is **engineering time** for the `tenant_id` retrofit,
not run-rate. Silo/Bridge should be funded only when a **named enterprise
opportunity** justifies the per-tenant operate cost (state it as: "+$X/tenant/month
to defend $Y ARR with data-residency requirement Z"). The **LLM spend cap**
(SAAS-3) is the one item with direct COGS impact: unmetered external model calls
are an unbounded per-tenant cost and the clearest near-term margin risk.

---

## 12. Confidence & honesty notes

- **Well-grounded (verified in code):** the single-tenant data plane, absence of
  control-plane tables, `attachTenant` default, unused `enforceTenant`, advisory
  human-gated reasoning, existing outbox/idempotency/RBAC/profile machinery, and
  the **§4.1 tenancy taxonomy** (26 problem-scoped tables; `agents`/`works`
  unscoped; `events_outbox` already carries `tenant_id`).
- **Standard practice (verify):** control-plane/application-plane split and
  silo/pool/bridge terminology (AWS SaaS guidance); Postgres RLS as a tenancy
  control, and the **`SET LOCAL` / connection-pool bleed** hazard and **`BYPASSRLS`**
  admin role (PostgreSQL docs — RLS + connection pooling is a known foot-gun);
  OIDC for delegated identity.
- **Architectural judgment (mine):** the Pool→Bridge recommendation, the
  raw-SPARQL-is-a-hazard call, and the roadmap sequencing. Defensible, not
  authoritative — a team optimizing for enterprise-first might rationally start
  at Silo.
- **Web-validated (June 2026 searches; sources in References):** the non-owner
  role + `FORCE ROW LEVEL SECURITY` requirement and the pooler session-state caveat
  (**fetched & read — AWS**); the LLM-gateway chokepoint + in-memory hierarchical
  budgets with ~11µs/req overhead (**fetched & read — Bifrost/DEV**). These
  *corrected/extended* the draft: the FORCE-RLS / non-owner point was missing, and
  the admin recommendation was **revised from `BYPASSRLS` to an explicit admin
  policy** on web grounds (processed as feedback, not blindly — `BYPASSRLS`
  genuinely disables all policies).
- **Web-reported but NOT individually fetched (verify before relying):**
  `tenant_id`-leading-index perf claim; tiered quota + degrade-to-cheaper-model;
  the dedicated-schema middle isolation tier. Cited to their search-surfaced
  sources; I have not read those pages in full.
- **Numbers deliberately left as parameters** (onboarding time T, noisy-neighbor
  budget X%, erasure window): these are business inputs and must be measured, not
  invented. The one external number I quote (~11µs/req) is the vendor's own claim —
  treat as illustrative, not a guarantee.

## References — verify independently

- ISO/IEC/IEEE 42010:2011, *Systems and software engineering — Architecture description*.
- M. Conway, "How Do Committees Invent?", *Datamation*, 1968.
- E. Brewer, CAP theorem (PODC 2000 keynote); D. Abadi, "Consistency Tradeoffs in Modern Distributed Database System Design (PACELC)", *IEEE Computer*, 2012.
- SEI, *quality-attribute scenarios* and ATAM (Bass, Clements, Kazman, *Software Architecture in Practice*, 3rd ed., 2012).
- M. Skelton & M. Pais, *Team Topologies*, IT Revolution, 2019.
- E. Evans, *Domain-Driven Design*, Addison-Wesley, 2003.
- PostgreSQL documentation — *Row Security Policies* (RLS).
- AWS, *SaaS Lens (Well-Architected)* and SaaS tenant-isolation guidance — terminology *silo/pool/bridge*, *control plane / application plane*.
- M. Nygard, *Documenting Architecture Decisions*, 2011 (ADR format).
- Greshake et al., "Not what you've signed up for: Compromising Real-World LLM-Integrated Applications with Indirect Prompt Injection", 2023.
- RFC 9457, *Problem Details for HTTP APIs* (already used by this backend).

### Web sources consulted (June 2026) — read where noted, otherwise search-surfaced

- **Fetched & read:** AWS, "Multi-tenant data isolation with PostgreSQL Row Level Security", *AWS Database Blog* — `SET app.current_tenant` per connection, the pgBouncer/session-state caveat, **table-owner bypasses RLS unless `FORCE ROW LEVEL SECURITY`**, and "connect as a role other than the object owner". <https://aws.amazon.com/blogs/database/multi-tenant-data-isolation-with-postgresql-row-level-security/>
- **Fetched & read:** P. Batta, "Building Hierarchical Budget Controls for Multi-Tenant LLM Gateways", *dev.to* — gateway as single enforcement point; four-tier (Customer→Team→Virtual-Key→Provider) **in-memory atomic-counter budgets (~11µs @ 5,000 RPS)**; provider failover on budget exhaustion; `reset_at` in error bodies. <https://dev.to/pranay_batta/building-hierarchical-budget-controls-for-multi-tenant-llm-gateways-ceo>
- **Search-surfaced (NOT individually fetched — verify):** `tenant_id`-leading composite index as the dominant RLS perf factor and "explicit admin policy over `BYPASSRLS`" — ricofritzsche.me, permit.io, oneuptime.com. Tiered quota (guaranteed/burst/hard) + degrade-to-cheaper-model + cached responses — softwareseni.com, pluralsight.com. Tiered isolation (shared-schema → dedicated-schema → dedicated-DB) — multiple SaaS-isolation posts.
