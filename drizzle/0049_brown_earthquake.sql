CREATE TABLE "conformance_findings" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"problem_id" text NOT NULL,
	"law" text NOT NULL,
	"rule" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"affected_claim_id" text,
	"detail" text NOT NULL,
	"observed" text,
	"action" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conformance_findings" ADD CONSTRAINT "conformance_findings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conformance_findings" ADD CONSTRAINT "conformance_findings_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conformance_findings_tenant_idx" ON "conformance_findings" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "conformance_findings_problem_idx" ON "conformance_findings" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "conformance_findings_law_idx" ON "conformance_findings" USING btree ("law");--> statement-breakpoint
CREATE INDEX "conformance_findings_resolved_at_idx" ON "conformance_findings" USING btree ("resolved_at");--> statement-breakpoint
CREATE UNIQUE INDEX "conformance_findings_open_uq" ON "conformance_findings" USING btree ("problem_id","law","rule","subject_type","subject_id") WHERE resolved_at IS NULL;--> statement-breakpoint

-- ADR-0027 (A5): full RLS contract for conformance_findings, mirroring the 0047
-- discipline and the 0034/0039 precedents.
--
-- A finding names WHICH tenant's ledger diverged and where. It is the record of
-- this system auditing itself, which makes it MORE sensitive than ordinary
-- problem data, not less: a leak here tells another tenant exactly where your
-- ledger is weak. Being "only self-audit output" is not a reason to skip
-- isolation, exactly as being "only coordination" was not a reason for leases.
--
-- Note there is no INSERT/UPDATE/DELETE route for this table at all — the
-- reconciliation run is the only writer. The grants below exist because that run
-- executes as problem_studio_app like every other request, not because any
-- client can reach them.
DROP TRIGGER IF EXISTS "conformance_findings_stamp_tenant_id" ON "conformance_findings";--> statement-breakpoint
CREATE TRIGGER "conformance_findings_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "conformance_findings"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');--> statement-breakpoint
ALTER TABLE "conformance_findings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conformance_findings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "conformance_findings_tenant_isolation" ON "conformance_findings";--> statement-breakpoint
CREATE POLICY "conformance_findings_tenant_isolation" ON "conformance_findings"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "conformance_findings" TO problem_studio_app;
