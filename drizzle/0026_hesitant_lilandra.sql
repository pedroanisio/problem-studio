CREATE TABLE "breakthrough_classifications" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"problem_id" text NOT NULL,
	"trial_id" text NOT NULL,
	"construction_id" text,
	"session_id" text,
	"classification_label" text NOT NULL,
	"primary_assignment" jsonb,
	"secondary" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"generative" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"composition_pattern" text,
	"mbc_check" jsonb,
	"qualifies" boolean,
	"nq_code" text,
	"disputed" boolean DEFAULT false NOT NULL,
	"disputed_alternatives" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"changelog" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ref" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "breakthrough_classifications" ADD CONSTRAINT "breakthrough_classifications_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "breakthrough_classifications" ADD CONSTRAINT "breakthrough_classifications_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "breakthrough_classifications" ADD CONSTRAINT "breakthrough_classifications_trial_id_trials_id_fk" FOREIGN KEY ("trial_id") REFERENCES "public"."trials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "breakthrough_classifications" ADD CONSTRAINT "breakthrough_classifications_construction_id_constructions_id_fk" FOREIGN KEY ("construction_id") REFERENCES "public"."constructions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "breakthrough_classifications" ADD CONSTRAINT "breakthrough_classifications_session_id_frame_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "breakthrough_classifications_tenant_idx" ON "breakthrough_classifications" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "breakthrough_classifications_problem_idx" ON "breakthrough_classifications" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "breakthrough_classifications_trial_idx" ON "breakthrough_classifications" USING btree ("trial_id");--> statement-breakpoint
CREATE INDEX "breakthrough_classifications_session_idx" ON "breakthrough_classifications" USING btree ("session_id");--> statement-breakpoint
-- Tenant Row-Level Security for the new problem-scoped table (mirrors
-- 0022_tenant_rls_enforce for structural_scans). tenant_id is stamped from the
-- parent problem by the shared trigger, then RLS isolates rows by tenant. The
-- app-role grant is also covered by 0025's ALTER DEFAULT PRIVILEGES; the explicit
-- per-table GRANT is kept for parity with the established pattern.
ALTER TABLE "breakthrough_classifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "breakthrough_classifications" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "breakthrough_classifications_tenant_isolation" ON "breakthrough_classifications";--> statement-breakpoint
CREATE POLICY "breakthrough_classifications_tenant_isolation" ON "breakthrough_classifications"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "breakthrough_classifications" TO problem_studio_app;--> statement-breakpoint
DROP TRIGGER IF EXISTS "breakthrough_classifications_stamp_tenant_id" ON "breakthrough_classifications";--> statement-breakpoint
CREATE TRIGGER "breakthrough_classifications_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "breakthrough_classifications"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');