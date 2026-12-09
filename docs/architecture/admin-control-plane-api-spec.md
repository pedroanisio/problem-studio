---
title: Admin Control-Plane API — Implementation Spec ("ready to use")
author: Claude (Anthropic), under the system-architect skill
date: 2026-06-08
disclaimer: |
  Nothing in this document should be taken for granted. Any statement,
  premise, or citation not backed by a verifiable reference or a real logical
  definition may be invalid, erroneous, or a hallucination. Symbols and paths
  are cited against this repo at HEAD; verify independently before building.
status: implemented
---

# Admin Control-Plane API — Implementation Spec

## Implementation status (2026-07-23)

**Shipped in commit `7074064` — "feat(control-plane): implement admin tenant API
to 'ready to use'"**, whose message states it "Implements the approved
docs/architecture/admin-control-plane-api-spec.md (§A–§F)". Verifiable against the tree:

- **19 admin routes** registered in
  [`registerTenantAdminRoutes`](../../src/application/tenancy/routes.ts) —
  the §A read surface, §B `reactivate`, §C API-key issue/list/rotate/revoke,
  §D membership list/add/patch/remove, §E `GET /admin/usage`, §F
  `GET`/`PUT …/recovery-policy` — plus the pre-existing provision/suspend/
  offboard/usage/model-config endpoints.
- **20 `requireOpsAdmin` guards** in the same file (every `/admin/**` handler).
- **Schema:** migration `drizzle/0028_natural_squadron_sinister.sql`
  (`api_keys.prefix/label/expires_at/last_used_at`; new
  `tenant_recovery_policies`).
- **OpenAPI:** every new route is documented in the `adminPaths` block of
  [`src/generated/openapi.ts`](../../src/generated/openapi.ts).
- **Tests:** [`test/routes/tenant-control-plane.test.ts`](../../test/routes/tenant-control-plane.test.ts)
  has a `describe` block per acceptance criterion (§A–§F).

**Two honest deviations remain — this spec is *not* implemented verbatim:**

1. **§E1 `usage_daily_rollup` does not exist.** No durable metering sink was
   built. `fleetUsage()` in
   [`src/application/tenancy/routes.ts`](../../src/application/tenancy/routes.ts)
   aggregates the **prunable `events_outbox`** live and therefore hard-codes the
   honesty flags `source: "outbox", incomplete: true` on every response — it
   never reports `source: "rollup"`. §4 of this spec pre-authorized that
   deferral (durability is an ADR item); the §E2 contract's `"rollup"`/
   `incomplete: false` branch is consequently **unreachable today**, and fleet
   totals silently undercount as the relay prunes history.
2. **The §3 Security/RLS criterion is only partly honored** (see the corrected
   checkbox below). The non-`ops_admin` 403 is proven in the **pg-mem** route
   suite, not in `test:postgres-rls`, and it covers **one** route
   (`GET /admin/tenants`), not "every `/admin/**` route".

Nothing else in §A–§D or §E2/§F2 is known to deviate. Treat every claim above as
untrusted until re-checked against the tree — symbols, not line numbers, are
cited so the references survive refactors.

> **Purpose.** Close the six control-plane gaps so the operator panel is
> *ready to use*. This is the **contract** (endpoints, schemas, status codes,
> invariants, data-model deltas, audit, acceptance tests) — not handler code.
>
> **ARCHITECTURAL REQUIREMENT (PALS's LAW):** the fleet-usage endpoint consumes
> derived/aggregated data. Its source (`events_outbox`) is prunable; treat any
> reading as **incomplete by default** and surface that explicitly (§E).

## 0. Scope

Adds to the existing surface in [src/application/tenancy/routes.ts](../../src/application/tenancy/routes.ts):

| Area | New endpoints |
|---|---|
| A. Tenant read surface | `GET /admin/tenants`, `GET /admin/tenants/{id}` |
| B. Lifecycle | `POST /admin/tenants/{id}/reactivate` (+ formal state machine) |
| C. API-key lifecycle | issue / list / rotate / revoke; **provision now returns a key** |
| D. Membership management | list / add / change-role / remove (federated identity; **no users table**) |
| E. Fleet usage | `GET /admin/usage` (+ durable `usage_daily_rollup`) |
| F. Recovery policy | `PUT /admin/tenants/{id}/recovery-policy` (**advisory**), `GET` returns effective |

Existing endpoints (`POST /admin/tenants`, `…/suspend`, `…/offboard`,
`…/usage`, `…/model-configs/{service}`) are **kept**; `POST /admin/tenants`
and `…/suspend` are **amended** (§C5, §B).

## 1. Conventions (apply to every endpoint below)

- **AuthZ.** All `/admin/**` routes go through `requireOpsAdmin`
  ([routes.ts:57](../../src/application/tenancy/routes.ts#L57)): `authenticate(req,["bearerAuth"])`
  → `rateLimit` → assert `req.auth.role === "ops_admin"`, else
  `Errors.forbidden` (`ER:FBD`, 403). API-key auth (`apiKeyAuth`) is **never**
  accepted on the admin plane.
- **Tenant-boundary / RLS.** Every endpoint here is a *privileged cross-tenant*
  operation. Admin queries MUST run in the ops DB context that is permitted to
  read across `tenant_id` (the same context the `…/usage` and `…/offboard`
  handlers already use). The fleet endpoints (§A list, §E) read **all** tenants
  and must be covered by an RLS test proving a non-`ops_admin` principal cannot
  reach them (extend `test:postgres-rls`).
- **Errors.** problem+json (RFC 9457) via existing factories
  ([src/application/errors/factories.ts](../../src/application/errors/factories.ts)).
  Reuse only existing codes — no new registry entries needed:

  | Situation | Factory | Code / HTTP |
  |---|---|---|
  | Bad body / params | `Errors.validationFailed` | `ER:VAL` / 422 |
  | Tenant/key/membership absent | `Errors.notFound` | `ER:NFD` / 404 |
  | Illegal state transition / invariant breach | `Errors.invalidStateTransition` | `ER:STATE` / 409 |
  | Duplicate (membership/tenant id) | `Errors.duplicateResource` | `ER:DUP` / 409 |
  | Not platform operator | `Errors.forbidden` | `ER:FBD` / 403 |
  | Capability not yet enforced (DR enforced mode) | `Errors.notImplemented`¹ | `ER:NIMP` / 501 |

  ¹ `ER:NIMP` is a registered code; if no `notImplemented` factory exists, add
  one mapping to it (drift-tested by the error registry).
- **Pagination.** List endpoints accept `?limit` (default `50`, max `200`) and
  `?offset` (default `0`). Response envelope:
  `{ "data": [...], "pagination": { "limit": N, "offset": N, "total": N } }`.
- **Idempotency.** `POST`/`PUT` honor `Idempotency-Key` (existing middleware,
  [idempotency.ts](../../src/generated/middleware/idempotency.ts)). Key **issuance**
  is non-idempotent by nature; a repeated `Idempotency-Key` returns the first
  result rather than minting a second secret.
- **Serialization.** `Date → ISO 8601` (existing `serializeRow` pattern). Money
  is integer **cents**. Never serialize an API-key `hash`.
- **Audit.** Every state-changing admin op emits an outbox event via
  `enqueueEvent` ([outbox.ts:29](../../src/generated/outbox.ts#L29)) inside the
  same transaction: `Tenant{Reactivated,…}`, `TenantApiKey{Issued,Rotated,Revoked}`,
  `TenantMembership{Added,RoleChanged,Removed}`, `TenantRecoveryPolicyUpdated`.

## 2. Data-model deltas (Drizzle — `src/generated/db/schema.ts`)

Generate migrations with `npm run db:generate` (the `0028_*`…`003x_*` range).

1. **`api_keys`** — add display/lifecycle columns (current cols: `id, tenant_id, hash, created_at, revoked_at`):
   - `label text` (nullable) — human label for the panel.
   - `prefix text NOT NULL` — **non-secret** first segment of the key (e.g. `psk_live_ab12cd`), shown in lists to identify a key without revealing it.
   - `expires_at timestamptz` (nullable) — optional expiry.
   - `last_used_at timestamptz` (nullable) — stamped (best-effort, async) by `lookupApiKey`.
   - Auth lookup ([auth.ts:76](../../src/generated/middleware/auth.ts#L76)) gains `AND (expires_at IS NULL OR expires_at > now())`.
2. **`tenant_recovery_policies`** — new: `{ tenant_id text PK → tenants.id ON DELETE CASCADE, rpo_minutes int, rto_minutes int, backup_expiry_window_days int, restore_drill_interval_days int, enforcement text NOT NULL DEFAULT 'advisory', updated_by text, updated_at timestamptz }`. `CHECK (enforcement IN ('advisory','enforced'))`.
3. **`usage_daily_rollup`** — new durable metering sink (see §E): `{ tenant_id text, day date, dimension text, key text, calls int NOT NULL DEFAULT 0, cost_cents int NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, day, dimension, key) }`, index on `(day)`.
4. **`memberships.role`** — keep `text`; add `CHECK (role IN ('admin','researcher','viewer'))` and enforce the same set with a Zod enum at the edge.
5. **auth module** — export `hashApiKey` and add `generateApiKey(): { raw, prefix, hash }` (raw = `psk_live_` + 32 bytes base62url via `node:crypto.randomBytes`).

---

## A. Tenant read surface

### A1 · `GET /admin/tenants`

List/enumerate tenants. **Unblocks panel Feature A.**

- **Query:** `status?` (`active|suspended|offboarding`), `plan?` (string), `q?` (case-insensitive substring on `name`), `limit?`, `offset?`. Sort: `created_at DESC, id ASC`.
- **200:**
  ```json
  {
    "data": [
      { "id": "t_123", "name": "Acme", "plan": "pro", "status": "active",
        "createdAt": "2026-06-01T00:00:00Z", "updatedAt": "2026-06-07T12:00:00Z" }
    ],
    "pagination": { "limit": 50, "offset": 0, "total": 1 }
  }
  ```
- **Errors:** `ER:VAL` (bad `status`/`limit`), `ER:FBD`.

### A2 · `GET /admin/tenants/{id}`

Read a single tenant back (currently impossible) plus cheap infra counts.

- **200:**
  ```json
  {
    "tenant": { "id": "t_123", "name": "Acme", "plan": "pro", "status": "active",
                "createdAt": "…", "updatedAt": "…" },
    "summary": { "memberships": 3, "activeApiKeys": 2, "modelConfigs": 1 }
  }
  ```
  Counts come from indexed infra tables (`memberships`, `api_keys WHERE revoked_at IS NULL`, `tenant_model_configs`) — **not** a scan of tenant-scoped data.
- **Errors:** `ER:NFD` (unknown id), `ER:FBD`.

---

## B. Tenant lifecycle — formal state machine

`tenant_status` enum is `active | suspended | offboarding`
([schema.ts:335](../../src/generated/db/schema.ts#L335)). Define transitions
once; `suspend`/`reactivate`/`offboard` are edges, not ad-hoc verbs:

| From → To | `suspend` | `reactivate` | `offboard` |
|---|---|---|---|
| `active` | → `suspended` | no-op `200` (idempotent) | → `offboarding`→deleted |
| `suspended` | no-op `200` | → `active` | → `offboarding`→deleted |
| `offboarding` | `409 ER:STATE` | `409 ER:STATE` | `409 ER:STATE` (terminal) |

Illegal edges raise `Errors.invalidStateTransition(msg, allowedNextStates)`.
**Amend** `suspendTenant` to reject `offboarding` (today it would no-op-update).

### B1 · `POST /admin/tenants/{id}/reactivate`

- **Body:** none.
- **200:** the updated tenant row (sets `status:"active", updatedAt:now`). From `active`, idempotent 200. Audit: `TenantReactivated`.
- **Errors:** `ER:NFD`; `ER:STATE` if `offboarding`; `ER:FBD`.

---

## C. API-key lifecycle

`api_keys` is consumed by auth but had **no writer** — a provisioned tenant
could not authenticate. This section makes onboarding functional.

Secrets: store **hash only** (`hashApiKey`, already); return the **raw key
exactly once**, never again; lists show `prefix` only.

### C1 · `POST /admin/tenants/{id}/api-keys` — issue

- **Body:**
  ```ts
  z.object({ label: z.string().min(1).max(120).optional(),
             expiresAt: z.string().datetime().optional() }).strict()
  ```
- **201:**
  ```json
  { "id": "ak_1", "tenantId": "t_123", "label": "panel",
    "prefix": "psk_live_ab12cd", "createdAt": "…", "expiresAt": null,
    "key": "psk_live_ab12cd…<shown once>" }
  ```
- **Errors:** `ER:NFD` (tenant), `ER:VAL`, `ER:FBD`. Audit: `TenantApiKeyIssued` (no secret in payload — id/prefix only).

### C2 · `GET /admin/tenants/{id}/api-keys` — list

- **200:** `{ "data": [ { "id","label","prefix","createdAt","expiresAt","lastUsedAt","revokedAt","active": <revoked_at IS NULL AND (expires_at IS NULL OR future)> } ], "pagination": {…} }`. **Never** returns `hash` or `key`.

### C3 · `POST /admin/tenants/{id}/api-keys/{keyId}/rotate`

- **Body:** `{ gracePeriodMinutes?: 0..1440 (default 0), label?, expiresAt? }`.
- **Behavior (one tx):** mint a new key (inherits `label` unless overridden); set the old key `revoked_at = now + gracePeriodMinutes`. Grace > 0 lets clients cut over before the old key dies.
- **201:** new-key body (as C1) plus `{ "rotatedFrom": "ak_1", "previousRevokesAt": "…" }`.
- **Errors:** `ER:NFD` (tenant or key), `ER:STATE` if the key is already revoked, `ER:FBD`. Audit: `TenantApiKeyRotated`.

### C4 · `POST /admin/tenants/{id}/api-keys/{keyId}/revoke`

- **Behavior:** set `revoked_at = now` if null; idempotent (already-revoked → 200 with original `revokedAt`).
- **200:** `{ "id":"ak_1", "revokedAt":"…" }`. Audit: `TenantApiKeyRevoked`.
- **Errors:** `ER:NFD`, `ER:FBD`.

### C5 · Amend `POST /admin/tenants` — deliver a key at provision

- **Body gains:** `issueOwnerApiKey: z.boolean().default(true)`.
- **201 response gains** (only when true):
  ```json
  { "tenant": {…}, "ownerMembership": {…},
    "apiKey": { "id":"ak_0", "prefix":"psk_live_…", "key":"<shown once>", "createdAt":"…" } }
  ```
  This closes the broken happy-path: provision now yields an immediately usable tenant. When `false`, response is unchanged and the operator issues a key later via C1.

---

## D. Membership management (federated identity — **no users table**)

Identity is upstream (JWT `subject`); the control plane owns the **binding**
`memberships{ userId, tenantId, role }` ([schema.ts:357](../../src/generated/db/schema.ts#L357)),
not user records. Roles: `admin | researcher | viewer` (matches RBAC in
[crud/register.ts:25](../../src/application/crud/register.ts#L25)).

**Invariant (enforced):** a tenant must always retain **≥ 1 `admin`**
membership. Removing or demoting the last admin → `409 ER:STATE`.

### D1 · `GET /admin/tenants/{id}/memberships`
- **200:** `{ "data":[{ "id","userId","role","createdAt","updatedAt" }], "pagination":{…} }`.

### D2 · `POST /admin/tenants/{id}/memberships` — add
- **Body:** `z.object({ userId: z.string().min(1).max(240), role: z.enum(["admin","researcher","viewer"]) }).strict()`.
- **201:** the membership. Unique `(tenantId,userId)` → duplicate is `ER:DUP`.
- **Errors:** `ER:NFD` (tenant), `ER:VAL`, `ER:DUP`, `ER:FBD`. Audit: `TenantMembershipAdded`.

### D3 · `PATCH /admin/tenants/{id}/memberships/{membershipId}` — change role
- **Body:** `{ role: "admin"|"researcher"|"viewer" }`.
- **200:** updated membership. Demoting the last admin → `ER:STATE`. Audit: `TenantMembershipRoleChanged`.

### D4 · `DELETE /admin/tenants/{id}/memberships/{membershipId}` — remove
- **200:** `{ "id": "...", "removed": true }`. Removing the last admin → `ER:STATE`. Audit: `TenantMembershipRemoved`.

---

## E. Fleet usage rollup

Per-tenant `…/usage` exists. A fleet view must **not** be a live scan of
`events_outbox` — that table is drained/pruned by the relay worker, so a scan
silently undercounts as history ages. Two-part design:

### E1 · Durable sink — `usage_daily_rollup`
A periodic job (or trigger) folds `ApiCallUsageRecorded` /
`ReasoningExternalUsageRecorded` outbox events into
`usage_daily_rollup(tenant_id, day, dimension, key, calls, cost_cents)`
**before** the relay prunes them. `dimension ∈ {operation, service}`. This is
the source of truth for billing/health.

### E2 · `GET /admin/usage`
- **Query:** `from` (date, default today−30d), `to` (date, default today), `groupBy ∈ {tenant, plan, operation, service}` (default `tenant`), `limit?`, `offset?`.
- **200:**
  ```json
  {
    "window": { "from": "2026-05-09", "to": "2026-06-08" },
    "totals": { "apiCalls": 12000, "externalReasoningCalls": 340, "externalReasoningCostCents": 5170 },
    "groupBy": "tenant",
    "data": [ { "key": "t_123", "apiCalls": 8000, "externalReasoningCalls": 200, "costCents": 3100 } ],
    "pagination": { "limit": 50, "offset": 0, "total": 1 },
    "source": "rollup",
    "incomplete": false
  }
  ```
- **Honesty fields (mandatory):** `source` is `"rollup"` once E1 ships; until then `"outbox"` with `incomplete: true` whenever the window predates outbox retention. **Never** report a fleet total without one of these flags.
- **Errors:** `ER:VAL` (bad dates/`groupBy`), `ER:FBD`.

---

## F. Recovery policy — advisory write

`GET …/recovery-policy` currently returns **global** config for every tenant
([routes.ts:176](../../src/application/tenancy/routes.ts#L176)). Make the panel
able to *set* per-tenant targets without manufacturing an SLA the platform
cannot honor.

### F1 · `GET /admin/tenants/{id}/recovery-policy` (amended)
- Returns the **effective** policy = per-tenant override (if any) merged over platform defaults (`tenantBackup*` getters, [config.ts:29](../../src/generated/config.ts#L29)), with provenance:
  ```json
  { "tenantId":"t_123",
    "backup": { "pitrRequired": true, "rpoMinutes": 15, "rtoMinutes": 60,
                "backupExpiryWindowDays": 30, "restoreDrillIntervalDays": 90 },
    "enforcement": "advisory",
    "source": "platform_default" }
  ```

### F2 · `PUT /admin/tenants/{id}/recovery-policy`
- **Body:** `z.object({ rpoMinutes: z.int().positive().optional(), rtoMinutes: z.int().positive().optional(), backupExpiryWindowDays: z.int().positive().optional(), restoreDrillIntervalDays: z.int().positive().optional(), enforcement: z.literal("advisory").default("advisory") }).strict()`.
- **Behavior:** upsert `tenant_recovery_policies`. `enforcement` is **forced `advisory`** — the API records the *target* for display/planning; the platform does **not yet** differentiate DR. `enforcement:"enforced"` is rejected with `ER:NIMP` (501) until DR automation exists.
- **200:** effective policy with `source:"tenant_override"`, `enforcement:"advisory"`. Audit: `TenantRecoveryPolicyUpdated`.
- **Errors:** `ER:NFD`, `ER:VAL`, `ER:NIMP` (enforced requested), `ER:FBD`.

> **Recorded decision (do not silently "fix" later):** writable per-tenant DR
> is *advisory* on purpose. Promoting to *enforced* is an operational capability
> (differentiated backup cadence + restore drills), out of scope for this API
> change. This belongs in an ADR before any `enforced` value is accepted.

---

## 3. "Ready to use" acceptance criteria

The panel is ready when all of these pass (Vitest + the Postgres RLS suite).
Boxes reflect the state of the tree after commit `7074064`; every proof lives in
[`test/routes/tenant-control-plane.test.ts`](../../test/routes/tenant-control-plane.test.ts)
unless stated otherwise.

- [x] **A** list returns provisioned tenants with working `status`/`plan`/`q` filters and pagination totals; `GET /{id}` round-trips a created tenant; `404 ER:NFD` for unknown. — `describe("A. tenant read surface")`.
- [x] **B** `reactivate` moves `suspended→active`; is idempotent from `active`; rejects `offboarding` with `409 ER:STATE`. `suspend` now also rejects `offboarding`. — `describe("B. tenant lifecycle — reactivate")`.
- [x] **C** provision returns a usable key; that raw key authenticates an app-plane request; rotate mints a new key and the old one stops working after grace; revoke is idempotent; lists never leak `hash`/`key`. — `describe("C. API-key lifecycle")`.
- [x] **D** add/list/change-role/remove work; the last-admin invariant blocks removal and demotion with `409 ER:STATE`; identity stays federated (no `users` table created). — `describe("D. membership management")`.
- [ ] **E — partial.** `GET /admin/usage` always carries `source` + `incomplete` (asserted in `describe("E. fleet usage")`), but **`source` is permanently `"outbox"`** because §E1's durable rollup was never built, and **no test asserts that fleet totals reconcile with the sum of per-tenant `…/usage`**. See "Implementation status" above.
- [x] **F** `PUT` records advisory targets; `GET` returns them with correct `source`/`enforcement`; `enforced` is refused with `501 ER:NIMP`. — `describe("F. recovery policy — advisory write")`.
- [ ] **Security/RLS — partial.** The non-`ops_admin` `403 ER:FBD` proof is **not** in `test:postgres-rls`; it lives in the **pg-mem** route suite — `it("rejects non-ops principals on the fleet read surface (403)")` in [`test/routes/tenant-control-plane.test.ts`](../../test/routes/tenant-control-plane.test.ts) — and it exercises **only** `GET /admin/tenants`, not every `/admin/**` route. `test:postgres-rls` ([`test/integration/tenant-rls.postgres.test.ts`](../../test/integration/tenant-rls.postgres.test.ts)) proves the *data-plane* RLS boundary, which is a different claim. Guard coverage is currently argued structurally (20 `requireOpsAdmin` call sites for 19 routes), not proven per-route.
- [x] **Docs** OpenAPI ([openapi.ts](../../src/generated/openapi.ts), `adminPaths`) documents every new route; `npm run check:docs` stays green.

## 4. Open decisions deferred to ADRs (out of this spec, by design)

Only two items are genuine product decisions and are intentionally **not**
resolved here (they are stubbed as advisory/interim so the panel ships):

1. **Usage metering durability** (§E1) — the rollup job/trigger and outbox
   retention contract. ADR before billing depends on it.
2. **DR tiering** (§F) — whether RPO/RTO become an enforced per-tenant product
   tier. ADR before `enforcement:"enforced"` is ever accepted.

Everything in §A–§D and the §E2/§F2 endpoints is fully specified and buildable
now against the existing schema, auth, error taxonomy, and outbox.
