CREATE TYPE "public"."artifact_kind" AS ENUM('AR:PSL', 'AR:CMP', 'AR:PRF', 'AR:COD', 'AR:RED', 'AR:DAT', 'AR:FRM');--> statement-breakpoint
ALTER TYPE "public"."agent_type" ADD VALUE 'tool';--> statement-breakpoint
ALTER TYPE "public"."agent_type" ADD VALUE 'system';--> statement-breakpoint
ALTER TYPE "public"."formal_model_type" ADD VALUE 'simulation' BEFORE 'other';--> statement-breakpoint
CREATE TABLE "trial_artifacts" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"problem_id" text NOT NULL,
	"trial_id" text NOT NULL,
	"kind" "artifact_kind" NOT NULL,
	"description" text NOT NULL,
	"media_type" text,
	"content" jsonb,
	"bundle_path" text,
	"manifest_root" text,
	"bundle_digest" text,
	"verified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "trial_artifacts_content_or_bundle" CHECK ("trial_artifacts"."content" IS NOT NULL OR "trial_artifacts"."bundle_path" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "trials" ADD COLUMN "parameters" jsonb;--> statement-breakpoint
ALTER TABLE "trial_artifacts" ADD CONSTRAINT "trial_artifacts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trial_artifacts" ADD CONSTRAINT "trial_artifacts_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trial_artifacts" ADD CONSTRAINT "trial_artifacts_trial_id_trials_id_fk" FOREIGN KEY ("trial_id") REFERENCES "public"."trials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trial_artifacts_tenant_idx" ON "trial_artifacts" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "trial_artifacts_problem_idx" ON "trial_artifacts" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "trial_artifacts_trial_idx" ON "trial_artifacts" USING btree ("trial_id");--> statement-breakpoint
CREATE INDEX "trial_artifacts_kind_idx" ON "trial_artifacts" USING btree ("trial_id","kind");--> statement-breakpoint
-- ADR-0003 D3 data migration: execution.progressMetric (singular) becomes
-- progressMetrics (array). No compatibility alias is kept.
UPDATE "trials"
SET "execution" = ("execution" - 'progressMetric')
  || jsonb_build_object('progressMetrics', jsonb_build_array("execution"->'progressMetric'))
WHERE "execution" ? 'progressMetric';
--> statement-breakpoint
-- RLS + tenant-stamp contract for the new tenant-owned table (same shape as
-- the post-0022 cohort, e.g. breakthrough_classifications in 0026).
ALTER TABLE "trial_artifacts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "trial_artifacts" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "trial_artifacts_tenant_isolation" ON "trial_artifacts";--> statement-breakpoint
CREATE POLICY "trial_artifacts_tenant_isolation" ON "trial_artifacts"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin')
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "trial_artifacts" TO problem_studio_app;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trial_artifacts_stamp_tenant_id" ON "trial_artifacts";--> statement-breakpoint
CREATE TRIGGER "trial_artifacts_stamp_tenant_id"
  BEFORE INSERT OR UPDATE OF "problem_id", "tenant_id" ON "trial_artifacts"
  FOR EACH ROW EXECUTE FUNCTION stamp_problem_scoped_tenant_id('problem_id');
