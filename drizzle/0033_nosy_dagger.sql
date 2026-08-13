CREATE TYPE "public"."session_disposition" AS ENUM('unreviewed', 'accepted', 'contested');--> statement-breakpoint
CREATE TABLE "session_assessments" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"frame_session_id" text NOT NULL,
	"claim_id" text NOT NULL,
	"disposition" "session_disposition" DEFAULT 'unreviewed' NOT NULL,
	"rationale" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "session_assessments" ADD CONSTRAINT "session_assessments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_assessments" ADD CONSTRAINT "session_assessments_frame_session_id_frame_sessions_id_fk" FOREIGN KEY ("frame_session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_assessments" ADD CONSTRAINT "session_assessments_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_assessments_tenant_idx" ON "session_assessments" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "session_assessments_session_idx" ON "session_assessments" USING btree ("frame_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "session_assessments_session_claim_uq" ON "session_assessments" USING btree ("frame_session_id","claim_id");