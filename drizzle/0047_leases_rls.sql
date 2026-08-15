-- ADR-0023: full RLS contract for leases (problem-scoped), mirroring the 0022
-- discipline and the 0039 justification_sets precedent.
--
-- A lease is advisory, but it still names WHICH tenant's session is working on
-- WHICH subject — so it is tenant-owned data and gets the same isolation as
-- every other problem-scoped table. Being "only coordination" is not a reason
-- to leak it.
DROP TRIGGER IF EXISTS "leases_stamp_tenant_id" ON "leases";--> statement-breakpoint
CREATE TRIGGER "leases_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "leases"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
ALTER TABLE "leases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "leases" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "leases_tenant_isolation" ON "leases";--> statement-breakpoint
CREATE POLICY "leases_tenant_isolation" ON "leases"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "leases" TO problem_studio_app;
