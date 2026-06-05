CREATE TABLE "limitations" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"hypothesis_id" text,
	"statement" text NOT NULL,
	"scope" text,
	"created_by_agent_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "limitations" ADD CONSTRAINT "limitations_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "limitations" ADD CONSTRAINT "limitations_hypothesis_id_claims_id_fk" FOREIGN KEY ("hypothesis_id") REFERENCES "public"."claims"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "limitations" ADD CONSTRAINT "limitations_created_by_agent_id_agents_id_fk" FOREIGN KEY ("created_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "limitations_problem_idx" ON "limitations" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "limitations_hypothesis_idx" ON "limitations" USING btree ("hypothesis_id");
