-- ADR-0026 (A3): audit completeness for system-derived mutations, and
-- write-path provenance.
--
-- Two holes, both of which exist today:
--
--   1. `claim_audit_log` records only AUTHORED transitions. The sweep demotes a
--      claim's quality_status from VRF to OPN — trusted knowledge losing its
--      status, the most consequential mutation this system performs — and
--      writes nothing here. "Who changed this claim?" is answerable for every
--      change an agent made and unanswerable for every change the system made
--      to itself. That is the wrong way round: an authored change has an author
--      to ask, a derived one has only its trail.
--
--      Part of the reason is structural. This table was born on the LIFECYCLE
--      axis (asserted/assumed/proven/refuted/superseded) and the sweep moves
--      the QUALITY axis, so VRF→OPN was literally inexpressible here.
--
--      A sentinel `system` agent would have been the easy fix and the wrong
--      one: a derived demotion would become indistinguishable from one that
--      agent authored, and the audit trail would be worse than empty — it would
--      be confidently wrong. ADR-0003: provenance is DECLARED, never inferred.
--
--   2. Nothing distinguished a row written through the API from a row written
--      by anything else. `withTenant` already sets app.tenant_id and app.role
--      per transaction; adding app.write_path and stamping it turns "this row
--      is wrong" into "this row is wrong AND did not come through the API" —
--      the difference between a mystery and a diagnosis.
--
-- Additive and backward-compatible. Existing rows keep their lifecycle-axis
-- values; the two NOT NULL relaxations widen what is accepted and reject
-- nothing that was legal before.

ALTER TABLE "claim_audit_log" ALTER COLUMN "new_state" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "claim_audit_log" ALTER COLUMN "changed_by_agent_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "claim_audit_log" ADD COLUMN "previous_quality_status" "quality_status";--> statement-breakpoint
ALTER TABLE "claim_audit_log" ADD COLUMN "new_quality_status" "quality_status";--> statement-breakpoint
ALTER TABLE "claim_audit_log" ADD COLUMN "system_actor" text;--> statement-breakpoint
ALTER TABLE "claim_audit_log" ADD COLUMN "law" text;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "write_path" text;--> statement-breakpoint
CREATE INDEX "claim_audit_log_system_actor_idx" ON "claim_audit_log" USING btree ("system_actor");--> statement-breakpoint

-- ── The invariants the relaxed NOT NULLs gave up ────────────────────────────
--
-- Dropping those two constraints would otherwise admit an audit row that
-- records nothing and names nobody.
--
-- `NOT VALID` so the migration does not scan the table: every historical row
-- satisfies both (all have new_state and changed_by_agent_id), and the
-- constraint is enforced for every INSERT and UPDATE from here on.
ALTER TABLE "claim_audit_log" DROP CONSTRAINT IF EXISTS "claim_audit_log_records_a_transition";--> statement-breakpoint
ALTER TABLE "claim_audit_log"
  ADD CONSTRAINT "claim_audit_log_records_a_transition"
  CHECK ("new_state" IS NOT NULL OR "new_quality_status" IS NOT NULL) NOT VALID;--> statement-breakpoint

ALTER TABLE "claim_audit_log" DROP CONSTRAINT IF EXISTS "claim_audit_log_declares_one_actor";--> statement-breakpoint
ALTER TABLE "claim_audit_log"
  ADD CONSTRAINT "claim_audit_log_declares_one_actor"
  CHECK (("changed_by_agent_id" IS NULL) <> ("system_actor" IS NULL)) NOT VALID;--> statement-breakpoint

-- ── Write-path provenance ───────────────────────────────────────────────────
--
-- The TRIGGER is the point. An application-level stamp is advisory: a writer
-- that sets its own provenance provides none. A BEFORE trigger overwrites
-- whatever the row carried with what the SESSION can prove, so a connection
-- that never ran set_config('app.write_path', …) — psql, a migration, an ETL
-- job, a compromised credential — is stamped 'direct' by construction, and a
-- direct writer cannot launder a row by supplying 'api' itself.
--
-- This is DIAGNOSIS, not prevention: it does not stop a direct write, it makes
-- one identifiable afterwards. Prevention is A9's problem.
CREATE OR REPLACE FUNCTION stamp_write_path() RETURNS trigger AS $$
BEGIN
  NEW."write_path" := COALESCE(NULLIF(current_setting('app.write_path', true), ''), 'direct');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

DROP TRIGGER IF EXISTS "claims_stamp_write_path" ON "claims";--> statement-breakpoint
CREATE TRIGGER "claims_stamp_write_path"
  BEFORE INSERT OR UPDATE ON "claims"
  FOR EACH ROW EXECUTE FUNCTION stamp_write_path();
