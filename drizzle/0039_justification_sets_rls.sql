-- ADR-0012: full RLS contract for justification_sets (problem-scoped),
-- mirroring the 0022 discipline.
DROP TRIGGER IF EXISTS "justification_sets_stamp_tenant_id" ON "justification_sets";--> statement-breakpoint
CREATE TRIGGER "justification_sets_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "justification_sets"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
ALTER TABLE "justification_sets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "justification_sets" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "justification_sets_tenant_isolation" ON "justification_sets";--> statement-breakpoint
CREATE POLICY "justification_sets_tenant_isolation" ON "justification_sets"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "justification_sets" TO problem_studio_app;
