-- ADR-0007 Phase 1: tenant-stamp backstop for session_assessments (parent-scoped
-- via frame_sessions), mirroring the 0022 trigger discipline. The CRUD layer
-- stamps tenant_id itself; this trigger is the DB-level invariant (Appendix A.2).
DROP TRIGGER IF EXISTS "session_assessments_stamp_tenant_id" ON "session_assessments";--> statement-breakpoint
CREATE TRIGGER "session_assessments_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "frame_session_id", "tenant_id" ON "session_assessments"
  FOR EACH ROW EXECUTE FUNCTION stamp_parent_scoped_tenant_id('frame_sessions', 'frame_session_id');
--> statement-breakpoint
ALTER TABLE "session_assessments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "session_assessments" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "session_assessments_tenant_isolation" ON "session_assessments";--> statement-breakpoint
CREATE POLICY "session_assessments_tenant_isolation" ON "session_assessments"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "session_assessments" TO problem_studio_app;
