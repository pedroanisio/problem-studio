---
title: "ADR-0019: Ephemeral Demo Sessions (Guided Demo, Layer 1 — v7.4.0)"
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

# ADR-0019: Ephemeral Demo Sessions (Guided Demo, Layer 1 — v7.4.0)

| | |
|---|---|
| **Status** | Accepted (operator directive: an assisted, guided demo — "kiosk mode on steroids") |
| **Date** | 2026-08-14 |
| **Scope** | `POST /demo/sessions`, `POST /admin/demo/purge`, tenant workspace cloning. No schema change. |

## 1. The decision, and why it is not read-only

This product's claim is that **the server refuses illegal moves and says exactly
why** (ADR-0015/0016/0017). A read-only demo can only *assert* that; it cannot
*show* it. So a guided demo must let the visitor WRITE — which means a visitor
cannot share a workspace with the next visitor, and must not touch anything real.

Each session therefore gets a **real, isolated, expiring tenant**, cloned from a
seeded template. The visitor can break it; the next visitor starts clean; the
template is never mutated.

## 2. Gating (the surface is anonymous by necessity)

A kiosk visitor holds no credential, so `POST /demo/sessions` is unauthenticated
— and therefore gated in depth: **`DEMO_MODE=on`** (absent it, the route answers
404 — a normal deployment cannot be talked into minting tenants for strangers),
a **configured template** (never an empty demo), a **platform-wide live-session
cap** (429; the response reports `activeSessions` so an operator can see
capacity), **IP rate limiting**, and a **key that expires** (the session goes
inert on its own). `POST /admin/demo/purge` reclaims dead sessions, ops-only.

## 3. Cloning correctness

Two invariants make a clone correct rather than merely plausible:

- **Order** — tables are emitted parent-first (Kahn over the FK DAG derived from
  the Drizzle schema); self-edges are excluded from ordering and restored in a
  second pass. A cycle between distinct tables (none exist today) degrades to a
  deterministic tail rather than hanging.
- **Remapping** — every row gets a new identity and every reference is rewritten
  to it. A copied row still pointing at the template's ids would be a
  cross-tenant reference: exactly the leak tenancy exists to prevent. Remapping
  is driven by **declared** foreign keys (plus the entity registry's array
  references, which Postgres cannot constrain) — never by value sniffing, so
  prose containing an id verbatim survives byte-identical. An out-of-scope
  reference is dropped to null, never left pointed at the source.

**Not cloned** (tenant-scoped but not workspace content): `events_outbox` —
copying a tenant's event history re-emits its past as if it had just happened;
`tenant_model_configs` — a visitor must not inherit the template's integrations
or secret references; `tenant_recovery_policies` — control-plane, not research.

## 4. Consequences

- Additive minor (7.4.0), **no migration** — sessions are ordinary tenants.
- New event `DemoSessionStarted`; four `DEMO_*` env vars, documented in
  `.env.example` and enforced by the environment-soundness guard.
- Layers 2–4 (guided tour engine, scenario scripts, presenter mode) consume
  this surface from the front and add no further API.
