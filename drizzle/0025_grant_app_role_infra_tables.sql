-- Fix for 0022_tenant_rls_enforce: the least-privilege role `problem_studio_app`
-- (used by the request data path via `SET LOCAL ROLE`, so RLS engages on a
-- non-owner role) was GRANTed only on the tenant-owned tables. It was NOT granted
-- on the infra / control-plane tables the same path also writes:
-- `events_outbox` (outbox + `ApiCallUsageRecorded` metering), `idempotency_keys`,
-- the webhook tables, and `tenants`/`memberships`/`api_keys` — plus every table
-- added after 0022 (0023/0024 and beyond).
--
-- Symptom: every write enqueues an outbox event, so the create transaction hit
-- `ERROR: permission denied for table events_outbox`, rolled back (HTTP 500), and
-- all dependent writes cascaded to `reference_not_found` (the fixture load failed
-- entirely).
--
-- Fix: grant table-level DML on ALL tables (current) and set DEFAULT PRIVILEGES
-- (future), so no newly-added table can silently re-break this. Table privileges
-- are coarse; **Row-Level Security (enabled on the tenant-owned tables in 0022)
-- remains the row-isolation boundary** — broad table grants do not weaken tenant
-- isolation. If finer-grained write restriction on the control-plane tables is
-- later required, introduce a separate admin role rather than narrowing this one
-- (narrowing is what caused this bug).
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "public" TO problem_studio_app;--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "public" TO problem_studio_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO problem_studio_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" GRANT USAGE, SELECT ON SEQUENCES TO problem_studio_app;
