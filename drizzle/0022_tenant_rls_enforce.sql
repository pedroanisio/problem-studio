DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'problem_studio_app') THEN
    EXECUTE 'CREATE ROLE problem_studio_app NOLOGIN';
  END IF;
END $$;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO problem_studio_app;--> statement-breakpoint
INSERT INTO "tenants" ("id", "name", "status", "plan", "created_at", "updated_at")
VALUES ('problem_studio_legacy', 'Problem Studio legacy tenant', 'active', 'legacy', now(), now())
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
CREATE OR REPLACE FUNCTION backfill_problem_scoped_tenant_id(child_table text, child_problem_column text) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format(
    'UPDATE %I child SET tenant_id = parent.tenant_id FROM problems parent WHERE child.%I = parent.id AND child.tenant_id IS NULL',
    child_table,
    child_problem_column
  );
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION backfill_parent_scoped_tenant_id(child_table text, parent_table text, child_parent_column text) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format(
    'UPDATE %I child SET tenant_id = parent.tenant_id FROM %I parent WHERE child.%I = parent.id AND child.tenant_id IS NULL',
    child_table,
    parent_table,
    child_parent_column
  );
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION backfill_deduplication_result_tenant_id() RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE deduplication_results child
  SET tenant_id = claims.tenant_id
  FROM claims
  WHERE child.source_table = 'claims'
    AND child.source_id = claims.id
    AND child.tenant_id IS NULL;

  UPDATE deduplication_results child
  SET tenant_id = facts.tenant_id
  FROM facts
  WHERE child.source_table = 'facts'
    AND child.source_id = facts.id
    AND child.tenant_id IS NULL;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION reject_null_tenant_id(table_name text) RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  null_count bigint;
BEGIN
  EXECUTE format('SELECT count(*) FROM %I WHERE tenant_id IS NULL', table_name) INTO null_count;
  IF null_count <> 0 THEN
    RAISE EXCEPTION 'tenant_id backfill incomplete for table %: % null rows remain', table_name, null_count;
  END IF;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION stamp_problem_scoped_tenant_id() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_id text;
  parent_tenant_id text;
BEGIN
  EXECUTE format('SELECT ($1).%I::text', TG_ARGV[0]) USING NEW INTO parent_id;
  IF parent_id IS NULL OR parent_id = '' THEN
    RAISE EXCEPTION 'tenant stamp requires % on %', TG_ARGV[0], TG_TABLE_NAME;
  END IF;

  SELECT tenant_id INTO parent_tenant_id FROM problems WHERE id = parent_id;
  IF parent_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant stamp parent problem not found for %.%=%', TG_TABLE_NAME, TG_ARGV[0], parent_id;
  END IF;

  NEW.tenant_id := parent_tenant_id;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION stamp_parent_scoped_tenant_id() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_id text;
  parent_tenant_id text;
BEGIN
  EXECUTE format('SELECT ($1).%I::text', TG_ARGV[1]) USING NEW INTO parent_id;
  IF parent_id IS NULL OR parent_id = '' THEN
    RAISE EXCEPTION 'tenant stamp requires % on %', TG_ARGV[1], TG_TABLE_NAME;
  END IF;

  EXECUTE format('SELECT tenant_id FROM %I WHERE id = $1', TG_ARGV[0])
    INTO parent_tenant_id
    USING parent_id;
  IF parent_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant stamp parent % not found for %.%=%', TG_ARGV[0], TG_TABLE_NAME, TG_ARGV[1], parent_id;
  END IF;

  NEW.tenant_id := parent_tenant_id;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION stamp_deduplication_result_tenant_id() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_tenant_id text;
BEGIN
  IF NEW.source_table = 'claims' THEN
    SELECT tenant_id INTO parent_tenant_id FROM claims WHERE id = NEW.source_id;
  ELSIF NEW.source_table = 'facts' THEN
    SELECT tenant_id INTO parent_tenant_id FROM facts WHERE id = NEW.source_id;
  ELSE
    parent_tenant_id := NEW.tenant_id;
  END IF;

  IF parent_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant stamp source not found for deduplication_results %.%', NEW.source_table, NEW.source_id;
  END IF;

  NEW.tenant_id := parent_tenant_id;
  RETURN NEW;
END;
$$;--> statement-breakpoint
UPDATE "problems" SET "tenant_id" = 'problem_studio_legacy' WHERE "tenant_id" IS NULL;--> statement-breakpoint
UPDATE "agents" SET "tenant_id" = 'problem_studio_legacy' WHERE "tenant_id" IS NULL;--> statement-breakpoint
UPDATE "works" SET "tenant_id" = 'problem_studio_legacy' WHERE "tenant_id" IS NULL;--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('claims', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('quotations', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('evidence', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('claim_relationships', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('clauses', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('constructions', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('obstructions', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('reductions', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('formal_models', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('citations', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('findings', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('limitations', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('facts', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('watch_conditions', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('observations', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('claim_corrections', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('frame_sessions', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('proposed_trials', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('status_corrections', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('directions', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('resumptions', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('attack_plans', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('review_patches', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('tooling_updates', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('archived_records', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('trials', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('gate_records', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('structural_scans', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('entity_equivalences', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('property_equivalences', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('ontology_axioms', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('canonical_triple_candidates', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('reasoning_inferences', 'problem_id');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('studios', 'problemId');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('questions', 'problemId');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('sources', 'problemId');--> statement-breakpoint
SELECT backfill_problem_scoped_tenant_id('problem_fragments', 'problemId');--> statement-breakpoint
SELECT backfill_parent_scoped_tenant_id('sessions', 'studios', 'studioId');--> statement-breakpoint
SELECT backfill_parent_scoped_tenant_id('verifications', 'claims', 'claim_id');--> statement-breakpoint
SELECT backfill_parent_scoped_tenant_id('disputes', 'claims', 'claim_id_1');--> statement-breakpoint
SELECT backfill_parent_scoped_tenant_id('claim_resolutions', 'claims', 'claim_id');--> statement-breakpoint
SELECT backfill_parent_scoped_tenant_id('claim_audit_log', 'claims', 'claim_id');--> statement-breakpoint
SELECT backfill_parent_scoped_tenant_id('fact_relationships', 'facts', 'fact_id_1');--> statement-breakpoint
SELECT backfill_parent_scoped_tenant_id('clause_status_updates', 'clauses', 'clause_id');--> statement-breakpoint
SELECT backfill_deduplication_result_tenant_id();--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('problems'); END $$;--> statement-breakpoint
ALTER TABLE "problems" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "problems" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "problems" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "problems_tenant_isolation" ON "problems";--> statement-breakpoint
CREATE POLICY "problems_tenant_isolation" ON "problems"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "problems" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('agents'); END $$;--> statement-breakpoint
ALTER TABLE "agents" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agents" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "agents_tenant_isolation" ON "agents";--> statement-breakpoint
CREATE POLICY "agents_tenant_isolation" ON "agents"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "agents" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('works'); END $$;--> statement-breakpoint
ALTER TABLE "works" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "works" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "works" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "works_tenant_isolation" ON "works";--> statement-breakpoint
CREATE POLICY "works_tenant_isolation" ON "works"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "works" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('claims'); END $$;--> statement-breakpoint
ALTER TABLE "claims" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "claims" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "claims" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "claims_tenant_isolation" ON "claims";--> statement-breakpoint
CREATE POLICY "claims_tenant_isolation" ON "claims"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "claims" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('facts'); END $$;--> statement-breakpoint
ALTER TABLE "facts" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "facts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "facts" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "facts_tenant_isolation" ON "facts";--> statement-breakpoint
CREATE POLICY "facts_tenant_isolation" ON "facts"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "facts" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('evidence'); END $$;--> statement-breakpoint
ALTER TABLE "evidence" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "evidence" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "evidence" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "evidence_tenant_isolation" ON "evidence";--> statement-breakpoint
CREATE POLICY "evidence_tenant_isolation" ON "evidence"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "evidence" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('citations'); END $$;--> statement-breakpoint
ALTER TABLE "citations" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "citations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "citations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "citations_tenant_isolation" ON "citations";--> statement-breakpoint
CREATE POLICY "citations_tenant_isolation" ON "citations"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "citations" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('quotations'); END $$;--> statement-breakpoint
ALTER TABLE "quotations" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "quotations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "quotations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "quotations_tenant_isolation" ON "quotations";--> statement-breakpoint
CREATE POLICY "quotations_tenant_isolation" ON "quotations"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "quotations" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('findings'); END $$;--> statement-breakpoint
ALTER TABLE "findings" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "findings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "findings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "findings_tenant_isolation" ON "findings";--> statement-breakpoint
CREATE POLICY "findings_tenant_isolation" ON "findings"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "findings" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('limitations'); END $$;--> statement-breakpoint
ALTER TABLE "limitations" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "limitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "limitations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "limitations_tenant_isolation" ON "limitations";--> statement-breakpoint
CREATE POLICY "limitations_tenant_isolation" ON "limitations"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "limitations" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('claim_relationships'); END $$;--> statement-breakpoint
ALTER TABLE "claim_relationships" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "claim_relationships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "claim_relationships" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "claim_relationships_tenant_isolation" ON "claim_relationships";--> statement-breakpoint
CREATE POLICY "claim_relationships_tenant_isolation" ON "claim_relationships"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "claim_relationships" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('clauses'); END $$;--> statement-breakpoint
ALTER TABLE "clauses" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "clauses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "clauses" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "clauses_tenant_isolation" ON "clauses";--> statement-breakpoint
CREATE POLICY "clauses_tenant_isolation" ON "clauses"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "clauses" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('constructions'); END $$;--> statement-breakpoint
ALTER TABLE "constructions" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "constructions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "constructions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "constructions_tenant_isolation" ON "constructions";--> statement-breakpoint
CREATE POLICY "constructions_tenant_isolation" ON "constructions"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "constructions" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('obstructions'); END $$;--> statement-breakpoint
ALTER TABLE "obstructions" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "obstructions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "obstructions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "obstructions_tenant_isolation" ON "obstructions";--> statement-breakpoint
CREATE POLICY "obstructions_tenant_isolation" ON "obstructions"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "obstructions" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('reductions'); END $$;--> statement-breakpoint
ALTER TABLE "reductions" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "reductions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reductions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "reductions_tenant_isolation" ON "reductions";--> statement-breakpoint
CREATE POLICY "reductions_tenant_isolation" ON "reductions"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "reductions" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('formal_models'); END $$;--> statement-breakpoint
ALTER TABLE "formal_models" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "formal_models" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "formal_models" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "formal_models_tenant_isolation" ON "formal_models";--> statement-breakpoint
CREATE POLICY "formal_models_tenant_isolation" ON "formal_models"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "formal_models" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('watch_conditions'); END $$;--> statement-breakpoint
ALTER TABLE "watch_conditions" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "watch_conditions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "watch_conditions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "watch_conditions_tenant_isolation" ON "watch_conditions";--> statement-breakpoint
CREATE POLICY "watch_conditions_tenant_isolation" ON "watch_conditions"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "watch_conditions" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('observations'); END $$;--> statement-breakpoint
ALTER TABLE "observations" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "observations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "observations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "observations_tenant_isolation" ON "observations";--> statement-breakpoint
CREATE POLICY "observations_tenant_isolation" ON "observations"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "observations" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('claim_corrections'); END $$;--> statement-breakpoint
ALTER TABLE "claim_corrections" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "claim_corrections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "claim_corrections" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "claim_corrections_tenant_isolation" ON "claim_corrections";--> statement-breakpoint
CREATE POLICY "claim_corrections_tenant_isolation" ON "claim_corrections"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "claim_corrections" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('frame_sessions'); END $$;--> statement-breakpoint
ALTER TABLE "frame_sessions" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "frame_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "frame_sessions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "frame_sessions_tenant_isolation" ON "frame_sessions";--> statement-breakpoint
CREATE POLICY "frame_sessions_tenant_isolation" ON "frame_sessions"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "frame_sessions" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('proposed_trials'); END $$;--> statement-breakpoint
ALTER TABLE "proposed_trials" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "proposed_trials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "proposed_trials" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "proposed_trials_tenant_isolation" ON "proposed_trials";--> statement-breakpoint
CREATE POLICY "proposed_trials_tenant_isolation" ON "proposed_trials"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "proposed_trials" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('status_corrections'); END $$;--> statement-breakpoint
ALTER TABLE "status_corrections" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "status_corrections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "status_corrections" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "status_corrections_tenant_isolation" ON "status_corrections";--> statement-breakpoint
CREATE POLICY "status_corrections_tenant_isolation" ON "status_corrections"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "status_corrections" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('directions'); END $$;--> statement-breakpoint
ALTER TABLE "directions" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "directions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "directions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "directions_tenant_isolation" ON "directions";--> statement-breakpoint
CREATE POLICY "directions_tenant_isolation" ON "directions"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "directions" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('resumptions'); END $$;--> statement-breakpoint
ALTER TABLE "resumptions" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "resumptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "resumptions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "resumptions_tenant_isolation" ON "resumptions";--> statement-breakpoint
CREATE POLICY "resumptions_tenant_isolation" ON "resumptions"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "resumptions" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('attack_plans'); END $$;--> statement-breakpoint
ALTER TABLE "attack_plans" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "attack_plans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "attack_plans" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "attack_plans_tenant_isolation" ON "attack_plans";--> statement-breakpoint
CREATE POLICY "attack_plans_tenant_isolation" ON "attack_plans"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "attack_plans" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('review_patches'); END $$;--> statement-breakpoint
ALTER TABLE "review_patches" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "review_patches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "review_patches" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "review_patches_tenant_isolation" ON "review_patches";--> statement-breakpoint
CREATE POLICY "review_patches_tenant_isolation" ON "review_patches"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "review_patches" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('tooling_updates'); END $$;--> statement-breakpoint
ALTER TABLE "tooling_updates" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "tooling_updates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tooling_updates" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tooling_updates_tenant_isolation" ON "tooling_updates";--> statement-breakpoint
CREATE POLICY "tooling_updates_tenant_isolation" ON "tooling_updates"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "tooling_updates" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('archived_records'); END $$;--> statement-breakpoint
ALTER TABLE "archived_records" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "archived_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "archived_records" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "archived_records_tenant_isolation" ON "archived_records";--> statement-breakpoint
CREATE POLICY "archived_records_tenant_isolation" ON "archived_records"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "archived_records" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('trials'); END $$;--> statement-breakpoint
ALTER TABLE "trials" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "trials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "trials" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "trials_tenant_isolation" ON "trials";--> statement-breakpoint
CREATE POLICY "trials_tenant_isolation" ON "trials"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "trials" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('gate_records'); END $$;--> statement-breakpoint
ALTER TABLE "gate_records" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "gate_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "gate_records" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "gate_records_tenant_isolation" ON "gate_records";--> statement-breakpoint
CREATE POLICY "gate_records_tenant_isolation" ON "gate_records"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "gate_records" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('structural_scans'); END $$;--> statement-breakpoint
ALTER TABLE "structural_scans" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "structural_scans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "structural_scans" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "structural_scans_tenant_isolation" ON "structural_scans";--> statement-breakpoint
CREATE POLICY "structural_scans_tenant_isolation" ON "structural_scans"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "structural_scans" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('entity_equivalences'); END $$;--> statement-breakpoint
ALTER TABLE "entity_equivalences" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "entity_equivalences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "entity_equivalences" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "entity_equivalences_tenant_isolation" ON "entity_equivalences";--> statement-breakpoint
CREATE POLICY "entity_equivalences_tenant_isolation" ON "entity_equivalences"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "entity_equivalences" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('property_equivalences'); END $$;--> statement-breakpoint
ALTER TABLE "property_equivalences" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "property_equivalences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "property_equivalences" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "property_equivalences_tenant_isolation" ON "property_equivalences";--> statement-breakpoint
CREATE POLICY "property_equivalences_tenant_isolation" ON "property_equivalences"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "property_equivalences" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('ontology_axioms'); END $$;--> statement-breakpoint
ALTER TABLE "ontology_axioms" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ontology_axioms" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ontology_axioms" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "ontology_axioms_tenant_isolation" ON "ontology_axioms";--> statement-breakpoint
CREATE POLICY "ontology_axioms_tenant_isolation" ON "ontology_axioms"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ontology_axioms" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('canonical_triple_candidates'); END $$;--> statement-breakpoint
ALTER TABLE "canonical_triple_candidates" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "canonical_triple_candidates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "canonical_triple_candidates" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "canonical_triple_candidates_tenant_isolation" ON "canonical_triple_candidates";--> statement-breakpoint
CREATE POLICY "canonical_triple_candidates_tenant_isolation" ON "canonical_triple_candidates"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "canonical_triple_candidates" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('reasoning_inferences'); END $$;--> statement-breakpoint
ALTER TABLE "reasoning_inferences" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "reasoning_inferences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reasoning_inferences" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "reasoning_inferences_tenant_isolation" ON "reasoning_inferences";--> statement-breakpoint
CREATE POLICY "reasoning_inferences_tenant_isolation" ON "reasoning_inferences"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "reasoning_inferences" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('studios'); END $$;--> statement-breakpoint
ALTER TABLE "studios" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "studios" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "studios" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "studios_tenant_isolation" ON "studios";--> statement-breakpoint
CREATE POLICY "studios_tenant_isolation" ON "studios"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "studios" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('questions'); END $$;--> statement-breakpoint
ALTER TABLE "questions" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "questions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "questions_tenant_isolation" ON "questions";--> statement-breakpoint
CREATE POLICY "questions_tenant_isolation" ON "questions"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "questions" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('sources'); END $$;--> statement-breakpoint
ALTER TABLE "sources" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "sources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sources" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "sources_tenant_isolation" ON "sources";--> statement-breakpoint
CREATE POLICY "sources_tenant_isolation" ON "sources"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "sources" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('problem_fragments'); END $$;--> statement-breakpoint
ALTER TABLE "problem_fragments" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "problem_fragments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "problem_fragments" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "problem_fragments_tenant_isolation" ON "problem_fragments";--> statement-breakpoint
CREATE POLICY "problem_fragments_tenant_isolation" ON "problem_fragments"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "problem_fragments" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('sessions'); END $$;--> statement-breakpoint
ALTER TABLE "sessions" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sessions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "sessions_tenant_isolation" ON "sessions";--> statement-breakpoint
CREATE POLICY "sessions_tenant_isolation" ON "sessions"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "sessions" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('verifications'); END $$;--> statement-breakpoint
ALTER TABLE "verifications" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "verifications" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "verifications_tenant_isolation" ON "verifications";--> statement-breakpoint
CREATE POLICY "verifications_tenant_isolation" ON "verifications"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "verifications" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('disputes'); END $$;--> statement-breakpoint
ALTER TABLE "disputes" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "disputes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "disputes" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "disputes_tenant_isolation" ON "disputes";--> statement-breakpoint
CREATE POLICY "disputes_tenant_isolation" ON "disputes"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "disputes" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('claim_resolutions'); END $$;--> statement-breakpoint
ALTER TABLE "claim_resolutions" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "claim_resolutions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "claim_resolutions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "claim_resolutions_tenant_isolation" ON "claim_resolutions";--> statement-breakpoint
CREATE POLICY "claim_resolutions_tenant_isolation" ON "claim_resolutions"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "claim_resolutions" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('claim_audit_log'); END $$;--> statement-breakpoint
ALTER TABLE "claim_audit_log" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "claim_audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "claim_audit_log" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "claim_audit_log_tenant_isolation" ON "claim_audit_log";--> statement-breakpoint
CREATE POLICY "claim_audit_log_tenant_isolation" ON "claim_audit_log"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "claim_audit_log" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('fact_relationships'); END $$;--> statement-breakpoint
ALTER TABLE "fact_relationships" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "fact_relationships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "fact_relationships" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "fact_relationships_tenant_isolation" ON "fact_relationships";--> statement-breakpoint
CREATE POLICY "fact_relationships_tenant_isolation" ON "fact_relationships"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "fact_relationships" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('deduplication_results'); END $$;--> statement-breakpoint
ALTER TABLE "deduplication_results" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "deduplication_results" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deduplication_results" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "deduplication_results_tenant_isolation" ON "deduplication_results";--> statement-breakpoint
CREATE POLICY "deduplication_results_tenant_isolation" ON "deduplication_results"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "deduplication_results" TO problem_studio_app;--> statement-breakpoint
DO $$ BEGIN PERFORM reject_null_tenant_id('clause_status_updates'); END $$;--> statement-breakpoint
ALTER TABLE "clause_status_updates" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "clause_status_updates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "clause_status_updates" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "clause_status_updates_tenant_isolation" ON "clause_status_updates";--> statement-breakpoint
CREATE POLICY "clause_status_updates_tenant_isolation" ON "clause_status_updates"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "clause_status_updates" TO problem_studio_app;--> statement-breakpoint
DROP TRIGGER IF EXISTS "claims_stamp_tenant_id" ON "claims";--> statement-breakpoint
CREATE TRIGGER "claims_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "claims"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "facts_stamp_tenant_id" ON "facts";--> statement-breakpoint
CREATE TRIGGER "facts_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "facts"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "evidence_stamp_tenant_id" ON "evidence";--> statement-breakpoint
CREATE TRIGGER "evidence_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "evidence"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "citations_stamp_tenant_id" ON "citations";--> statement-breakpoint
CREATE TRIGGER "citations_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "citations"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "quotations_stamp_tenant_id" ON "quotations";--> statement-breakpoint
CREATE TRIGGER "quotations_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "quotations"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "findings_stamp_tenant_id" ON "findings";--> statement-breakpoint
CREATE TRIGGER "findings_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "findings"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "limitations_stamp_tenant_id" ON "limitations";--> statement-breakpoint
CREATE TRIGGER "limitations_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "limitations"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "claim_relationships_stamp_tenant_id" ON "claim_relationships";--> statement-breakpoint
CREATE TRIGGER "claim_relationships_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "claim_relationships"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "clauses_stamp_tenant_id" ON "clauses";--> statement-breakpoint
CREATE TRIGGER "clauses_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "clauses"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "constructions_stamp_tenant_id" ON "constructions";--> statement-breakpoint
CREATE TRIGGER "constructions_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "constructions"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "obstructions_stamp_tenant_id" ON "obstructions";--> statement-breakpoint
CREATE TRIGGER "obstructions_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "obstructions"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "reductions_stamp_tenant_id" ON "reductions";--> statement-breakpoint
CREATE TRIGGER "reductions_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "reductions"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "formal_models_stamp_tenant_id" ON "formal_models";--> statement-breakpoint
CREATE TRIGGER "formal_models_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "formal_models"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "watch_conditions_stamp_tenant_id" ON "watch_conditions";--> statement-breakpoint
CREATE TRIGGER "watch_conditions_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "watch_conditions"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "observations_stamp_tenant_id" ON "observations";--> statement-breakpoint
CREATE TRIGGER "observations_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "observations"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "claim_corrections_stamp_tenant_id" ON "claim_corrections";--> statement-breakpoint
CREATE TRIGGER "claim_corrections_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "claim_corrections"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "frame_sessions_stamp_tenant_id" ON "frame_sessions";--> statement-breakpoint
CREATE TRIGGER "frame_sessions_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "frame_sessions"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "proposed_trials_stamp_tenant_id" ON "proposed_trials";--> statement-breakpoint
CREATE TRIGGER "proposed_trials_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "proposed_trials"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "status_corrections_stamp_tenant_id" ON "status_corrections";--> statement-breakpoint
CREATE TRIGGER "status_corrections_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "status_corrections"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "directions_stamp_tenant_id" ON "directions";--> statement-breakpoint
CREATE TRIGGER "directions_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "directions"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "resumptions_stamp_tenant_id" ON "resumptions";--> statement-breakpoint
CREATE TRIGGER "resumptions_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "resumptions"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "attack_plans_stamp_tenant_id" ON "attack_plans";--> statement-breakpoint
CREATE TRIGGER "attack_plans_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "attack_plans"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "review_patches_stamp_tenant_id" ON "review_patches";--> statement-breakpoint
CREATE TRIGGER "review_patches_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "review_patches"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "tooling_updates_stamp_tenant_id" ON "tooling_updates";--> statement-breakpoint
CREATE TRIGGER "tooling_updates_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "tooling_updates"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "archived_records_stamp_tenant_id" ON "archived_records";--> statement-breakpoint
CREATE TRIGGER "archived_records_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "archived_records"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "trials_stamp_tenant_id" ON "trials";--> statement-breakpoint
CREATE TRIGGER "trials_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "trials"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "gate_records_stamp_tenant_id" ON "gate_records";--> statement-breakpoint
CREATE TRIGGER "gate_records_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "gate_records"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "structural_scans_stamp_tenant_id" ON "structural_scans";--> statement-breakpoint
CREATE TRIGGER "structural_scans_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "structural_scans"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "entity_equivalences_stamp_tenant_id" ON "entity_equivalences";--> statement-breakpoint
CREATE TRIGGER "entity_equivalences_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "entity_equivalences"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "property_equivalences_stamp_tenant_id" ON "property_equivalences";--> statement-breakpoint
CREATE TRIGGER "property_equivalences_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "property_equivalences"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "ontology_axioms_stamp_tenant_id" ON "ontology_axioms";--> statement-breakpoint
CREATE TRIGGER "ontology_axioms_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "ontology_axioms"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "canonical_triple_candidates_stamp_tenant_id" ON "canonical_triple_candidates";--> statement-breakpoint
CREATE TRIGGER "canonical_triple_candidates_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "canonical_triple_candidates"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "reasoning_inferences_stamp_tenant_id" ON "reasoning_inferences";--> statement-breakpoint
CREATE TRIGGER "reasoning_inferences_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "reasoning_inferences"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "studios_stamp_tenant_id" ON "studios";--> statement-breakpoint
CREATE TRIGGER "studios_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problemId", "tenant_id" ON "studios"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problemId');--> statement-breakpoint
DROP TRIGGER IF EXISTS "questions_stamp_tenant_id" ON "questions";--> statement-breakpoint
CREATE TRIGGER "questions_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problemId", "tenant_id" ON "questions"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problemId');--> statement-breakpoint
DROP TRIGGER IF EXISTS "sources_stamp_tenant_id" ON "sources";--> statement-breakpoint
CREATE TRIGGER "sources_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problemId", "tenant_id" ON "sources"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problemId');--> statement-breakpoint
DROP TRIGGER IF EXISTS "problem_fragments_stamp_tenant_id" ON "problem_fragments";--> statement-breakpoint
CREATE TRIGGER "problem_fragments_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problemId", "tenant_id" ON "problem_fragments"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problemId');--> statement-breakpoint
DROP TRIGGER IF EXISTS "sessions_stamp_tenant_id" ON "sessions";--> statement-breakpoint
CREATE TRIGGER "sessions_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "studioId", "tenant_id" ON "sessions"
  FOR EACH ROW EXECUTE FUNCTION stamp_parent_scoped_tenant_id('studios', 'studioId');--> statement-breakpoint
DROP TRIGGER IF EXISTS "verifications_stamp_tenant_id" ON "verifications";--> statement-breakpoint
CREATE TRIGGER "verifications_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "claim_id", "tenant_id" ON "verifications"
  FOR EACH ROW EXECUTE FUNCTION stamp_parent_scoped_tenant_id('claims', 'claim_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "disputes_stamp_tenant_id" ON "disputes";--> statement-breakpoint
CREATE TRIGGER "disputes_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "claim_id_1", "tenant_id" ON "disputes"
  FOR EACH ROW EXECUTE FUNCTION stamp_parent_scoped_tenant_id('claims', 'claim_id_1');--> statement-breakpoint
DROP TRIGGER IF EXISTS "claim_resolutions_stamp_tenant_id" ON "claim_resolutions";--> statement-breakpoint
CREATE TRIGGER "claim_resolutions_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "claim_id", "tenant_id" ON "claim_resolutions"
  FOR EACH ROW EXECUTE FUNCTION stamp_parent_scoped_tenant_id('claims', 'claim_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "claim_audit_log_stamp_tenant_id" ON "claim_audit_log";--> statement-breakpoint
CREATE TRIGGER "claim_audit_log_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "claim_id", "tenant_id" ON "claim_audit_log"
  FOR EACH ROW EXECUTE FUNCTION stamp_parent_scoped_tenant_id('claims', 'claim_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "fact_relationships_stamp_tenant_id" ON "fact_relationships";--> statement-breakpoint
CREATE TRIGGER "fact_relationships_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "fact_id_1", "tenant_id" ON "fact_relationships"
  FOR EACH ROW EXECUTE FUNCTION stamp_parent_scoped_tenant_id('facts', 'fact_id_1');--> statement-breakpoint
DROP TRIGGER IF EXISTS "clause_status_updates_stamp_tenant_id" ON "clause_status_updates";--> statement-breakpoint
CREATE TRIGGER "clause_status_updates_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "clause_id", "tenant_id" ON "clause_status_updates"
  FOR EACH ROW EXECUTE FUNCTION stamp_parent_scoped_tenant_id('clauses', 'clause_id');--> statement-breakpoint
DROP TRIGGER IF EXISTS "deduplication_results_stamp_tenant_id" ON "deduplication_results";--> statement-breakpoint
CREATE TRIGGER "deduplication_results_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "source_table", "source_id", "tenant_id" ON "deduplication_results"
  FOR EACH ROW EXECUTE FUNCTION stamp_deduplication_result_tenant_id();--> statement-breakpoint
