CREATE TYPE "public"."lease_subject_type" AS ENUM('claim', 'direction');--> statement-breakpoint
CREATE TABLE "leases" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"problem_id" text NOT NULL,
	"subject_type" "lease_subject_type" NOT NULL,
	"subject_id" text NOT NULL,
	"frame_session_id" text NOT NULL,
	"acquired_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"released_at" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "leases" ADD CONSTRAINT "leases_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leases" ADD CONSTRAINT "leases_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leases" ADD CONSTRAINT "leases_frame_session_id_frame_sessions_id_fk" FOREIGN KEY ("frame_session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "leases_tenant_idx" ON "leases" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "leases_problem_idx" ON "leases" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "leases_frame_session_idx" ON "leases" USING btree ("frame_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "leases_subject_uq" ON "leases" USING btree ("subject_type","subject_id");