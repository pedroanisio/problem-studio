---
title: "ADR-0018: Self-Service Identity and Tenant Self-Service Settings (v7.3.0)"
status: accepted
date: "2026-08-14"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5 via Claude Code"
  date: "2026-08-14"
---

# ADR-0018: Self-Service Identity and Tenant Self-Service Settings (v7.3.0)

| | |
|---|---|
| **Status** | Accepted (operator directive: the front must implement login/register and settings) |
| **Date** | 2026-08-14 |
| **Scope** | `/auth/register`, `/auth/login`, `/auth/me`; `/tenant/model-configs*`, `/tenant/api-keys*`; `users` table (migration 0043) |

## 1. Decision

1. **Identity stays delegated; minting moves in-house.** The middleware's
   bearer verification is unchanged — `/auth/login` now MINTS the same local
   bearer format (HMAC over `AUTH_ACCESS_TOKEN_SECRET`, 12h expiry, claims
   `sub`/`tenant_id`/`roles: [researcher, admin]`) for users stored in the new
   GLOBAL `users` table (scrypt hashes only; email unique).
2. **Registration provisions a personal tenant** (owner membership) so a fresh
   registrant drives the data plane immediately — the tenant realm already
   accepts bearer JWTs everywhere (ADR-0017 era). Duplicate email → 409;
   unknown-email and wrong-password login failures are byte-identical 401s.
3. **`/tenant/*` is the identity-bound self-service surface** — bearer-only by
   design (an x-api-key names a tenant, not a person; a credential must not
   manage the credential set it belongs to). Always scoped to the ACTING
   tenant from the token: model-configs (same body, serializers and env-var-
   name secret discipline as the ops-admin twin) and API keys (raw value
   shown exactly once at mint; list never carries it; revoke self-scoped).
4. **`users` is exempt from tenant RLS** with recorded rationale: login
   resolves email → user BEFORE any tenant context exists. `tenantId` on the
   row names the personal tenant; FK cascade covers offboarding.
5. **Ops-admin control plane is untouched** — `/admin/*` remains bearer-only
   ops_admin; fleet administration and cross-tenant operations never
   flow through self-service.

## 2. Consequences

- Additive minor (7.3.0); migration `0043` (users table). Events:
  `UserRegistered`, `TenantModelConfigChanged` (+ existing key events).
- The security-truth guard (7.2.1) gains the identity-bound exemption:
  `/auth/me` and `/tenant/*` declare bearer-only because they ENFORCE
  bearer-only — pinned by a test that presents an x-api-key and gets 401.
- The front can now ship real `/login`, `/register` and `/settings` routes;
  its deployment-key mode (`/config.js`) remains valid for kiosk deployments.
