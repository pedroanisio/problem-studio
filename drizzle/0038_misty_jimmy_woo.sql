CREATE TABLE "justification_sets" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"problem_id" text NOT NULL,
	"claim_id" text NOT NULL,
	"members" text[] NOT NULL,
	"note" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "justification_sets" ADD CONSTRAINT "justification_sets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "justification_sets" ADD CONSTRAINT "justification_sets_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "justification_sets" ADD CONSTRAINT "justification_sets_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "justification_sets_tenant_idx" ON "justification_sets" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "justification_sets_problem_idx" ON "justification_sets" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "justification_sets_claim_idx" ON "justification_sets" USING btree ("claim_id");