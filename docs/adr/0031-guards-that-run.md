---
title: "ADR-0031: Guards That Run (v9.8.0)"
status: accepted
date: "2026-08-15"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-15"
---

# ADR-0031: Guards That Run (v9.8.0)

| | |
|---|---|
| **Status** | Accepted — additive; one CI step widened, no runtime code changed |
| **Date** | 2026-08-15 |
| **Scope** | `.github/workflows/ci.yml`, `package.json` (`test:postgres`), `Makefile`; `test/_helpers/real-postgres.ts`, `tenant-owned-tables.ts`, `tenant-rls-rules.ts`, `plpgsql-refs.ts`, `ci-postgres-wiring.ts`; three new `test/architecture/` guards |
| **Reported by** | `drift-risk-map.md` — findings #1, #2, #3, all CRITICAL |
| **Builds on** | [ADR-0028](./0028-parity-guard-and-adversarial-bypass.md) §3.1 (the skip-not-fail incident), [ADR-0029](./0029-database-backstops-and-scheduled-reconciliation.md) (the PL/pgSQL backstops), [ADR-0023](./0023-advisory-leases-and-session-feed.md) §5 (listed-but-never-seeded) |

## 1. One failure mode, three instances

The drift audit found this repository unusually well guarded and the residual
risk concentrated in a single shape: **guards that exist, are correct, and do
not run — or run against a substitute that cannot express what they check.**

None of the three CRITICAL findings was a missing test. All three were tests or
constraints whose *feedback path* was broken, which is the harder class, because
the dashboard reads green.

### D1 — 55 assertions never ran in CI, and reported as *skipped*

`ci.yml` stood up a Postgres 16 service and ran **one file** against it
(`test:postgres-rls`). The adversarial-bypass suite, the A9 backstop proof, the
S3 gate-serialization race and the A3 write-path provenance proof — every suite
written precisely because pg-mem models no triggers, no RLS and no constraint
behaviour — were outside that step. They did not fail there. Each gates on
`REAL_POSTGRES_DATABASE_URL` and, without it, reports as **skipped**.

This is not hypothetical: ADR-0028 §3.1 records the same behaviour silently
disabling two thirds of the adversarial suite during development, with a summary
line reading `12 passed | 11 skipped`.

### D2 — the RLS proof said "every tenant-owned table" and meant "every entry in the array above"

`tenant-rls.postgres.test.ts` iterated a hand-written 54-entry array while
`schema.ts` declared **62** tables with a `tenant_id` column. Adding a
sixty-third tomorrow would have extended the gap with no signal.

ADR-0023 §5 found this defect once already, mirrored — three tables *listed but
never seeded*, so their isolation was unproven rather than broken. A hand-mirror
failing in both directions inside one release is the argument for a generator,
not for another careful review.

### D3 — PL/pgSQL trigger bodies name columns as string literals

`frame_claim_evidence_backstop()` reads `NEW."quality_status"`, `e."supports"`
and `e."lifecycle"` inside a function body. Rename `evidence.supports` and
`tsc` passes (the trigger is a SQL string), `db:generate` emits the rename,
`check:db-generate` passes (the snapshot chain is intact), and the entire pg-mem
suite passes (pg-mem models no triggers at all). The first signal is production.

## 2. Decisions

### 2.1 CI runs every real-Postgres proof, and a missing database fails

`npm run test:postgres` executes `test/integration` against the workflow's
Postgres service. The narrower `test:postgres-rls` remains as a developer
convenience and as `make test-postgres-rls`.

The step also sets **`REQUIRE_REAL_POSTGRES=1`**, and every proof suite now
gates through one shared helper (`test/_helpers/real-postgres.ts`) that reads
both variables:

| URL | required | result |
|---|---|---|
| present | either | runs |
| absent | no | skips — a developer without a database |
| absent | **yes** | **fails**, naming what is missing |

Skipping stays the right default locally. What is not right is skipping in a
pipeline that was configured to prove these.

### 2.2 The wiring itself is under test

`REQUIRE_REAL_POSTGRES` only helps while something sets it. So
`test/architecture/postgres-proofs-run-in-ci.test.ts` reads `ci.yml` and
`package.json` as data and asserts that every `*.postgres.test.ts` file is
selected by a step that provides a database, that the step also requires one,
and that no suite carries a private `describe.skip` gate. It needs no database,
so it runs in the default suite on every commit.

### 2.3 The tenant-owned table list is derived, and its exemptions are the deliverable

`test/_helpers/tenant-owned-tables.ts` derives the set from drizzle metadata.
Eight tables are declared exempt with a rationale — the control plane resolves
identity **before** any tenant context exists, so a policy reading
`app.tenant_id` could never be satisfied on the queries that must work first.

Two of those eight (`idempotency_keys`, `tenant_deletion_certificates`) were
**not** in the audit's list of six. That list was grepped for
`tenantId: text("tenant_id")` and these spell the property differently. Reading
drizzle metadata instead of source text found two tables a careful reading of
the same file missed — which is the argument for derivation, restated.

Checked in both directions, per the `UNDETECTED_LAWS` idiom: an exemption for a
table that has since gained FORCE RLS is a stale claim, and a stale claim masks
the next real gap. A companion rule fences each exempt table to the control-plane
modules its rationale actually covers.

### 2.4 Effective triggers resolve against the schema

`test/architecture/plpgsql-column-refs.test.ts` folds `drizzle/*.sql` into the
state the database ends up in — the last `CREATE OR REPLACE FUNCTION` per name,
and the triggers still installed after every `DROP TRIGGER` — then resolves every
`NEW.`/`OLD.` reference, every aliased column, and every string argument passed
to a trigger function against `schema.ts`.

Only the **effective** objects are checked, and that is the only sound reading:
migrations are immutable history, so a one-shot backfill written in `0022`
legitimately names a column a later migration renamed. What must agree with
today's schema is what the database ends up running.

## 3. What these guards do NOT prove

- **Trigger logic.** This resolves that a reference exists, not that the
  backstop is right. That is what the real-Postgres suites do — which is why
  D1 had to be fixed first for D3's guard to be worth having.
- **Absence of a cross-tenant leak.** The exemption list records *why* a table
  sits outside the FORCE-RLS proof. It does not assert the table is unreachable.
- **That an exemption is justified**, only that it is recorded and still true.

## 4. Consequences

- Additive minor (9.8.0). No runtime code changed; one CI step widened.
- CI gains ~3s of real-Postgres work and 55 assertions that previously did not
  execute.
- `make verify` mirrors the widened step (`check:env` asserts the mirror).
- Adding a tenant-owned table now fails the RLS proof until it is seeded or
  declared exempt with a reason. That failure is the guard, not an obstacle.

## 5. Residual risk, recorded

Migration `0025_grant_app_role_infra_tables.sql` grants `problem_studio_app`
SELECT/INSERT/UPDATE/DELETE on **ALL TABLES IN SCHEMA public**. The eight exempt
tables therefore have no RLS *and* are reachable by the tenant-scoped role.
Nothing in the application reaches them from inside a tenant transaction today —
that is what the access fence in §2.3 pins — but a fence in the application layer
is a weaker artifact than a policy in the database.

The available hardening is non-FORCE `ENABLE ROW LEVEL SECURITY` on those tables:
it binds `problem_studio_app` while leaving the owner-role control plane (which
never sets `app.tenant_id`) working. `events_outbox` is the awkward one — its
`tenant_id` is nullable by construction and the webhook worker drains it across
tenants — so it would need a policy admitting NULL rather than the standard
predicate.

That is a schema change with its own migration and its own proof. It is
**recorded here as open, not closed**, and it is outside the scope of these
three findings, which are about a broken feedback path rather than a
demonstrated leak.
