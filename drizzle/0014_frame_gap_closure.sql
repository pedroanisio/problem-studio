ALTER TYPE "public"."evidence_type" ADD VALUE 'E:COD';--> statement-breakpoint
CREATE TABLE "archived_records" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"from_collection" text NOT NULL,
	"original_id" text NOT NULL,
	"reason" text NOT NULL,
	"superseded_at" timestamp with time zone,
	"record" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attack_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"status" text NOT NULL,
	"goal" text NOT NULL,
	"basis" jsonb,
	"planned_gates" jsonb,
	"do_not_repeat" text[] DEFAULT '{}'::text[] NOT NULL,
	"executed" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "directions" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"direction_id" text NOT NULL,
	"status" "frontier_status" NOT NULL,
	"label" text NOT NULL,
	"basis" text[] DEFAULT '{}'::text[] NOT NULL,
	"proposed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "resumptions" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"dead" text[] DEFAULT '{}'::text[] NOT NULL,
	"promising" text[] DEFAULT '{}'::text[] NOT NULL,
	"untried" text[] DEFAULT '{}'::text[] NOT NULL,
	"next_action" text,
	"do_not_repeat" text[] DEFAULT '{}'::text[] NOT NULL,
	"promising_additions" text[] DEFAULT '{}'::text[] NOT NULL,
	"do_not_repeat_additions" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_patches" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"status" text NOT NULL,
	"keep_problem_verdict" "problem_verdict",
	"note" text,
	"applied_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "status_corrections" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"statement" text NOT NULL,
	"reason" text,
	"old_status" jsonb,
	"new_status" jsonb,
	"old_label" text,
	"new_label" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tooling_updates" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"status" text NOT NULL,
	"keep_problem_verdict" "problem_verdict",
	"applied_at" timestamp with time zone,
	"added_by_agent_id" text,
	"artifact" text,
	"note" text,
	"produced_evidence" "evidence_type"[] DEFAULT '{}'::evidence_type[] NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD COLUMN "rank" integer;--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD COLUMN "success_criterion" text;--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD COLUMN "predicted_failure_mode" jsonb;--> statement-breakpoint
ALTER TABLE "archived_records" ADD CONSTRAINT "archived_records_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attack_plans" ADD CONSTRAINT "attack_plans_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "directions" ADD CONSTRAINT "directions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resumptions" ADD CONSTRAINT "resumptions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_patches" ADD CONSTRAINT "review_patches_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_corrections" ADD CONSTRAINT "status_corrections_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tooling_updates" ADD CONSTRAINT "tooling_updates_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tooling_updates" ADD CONSTRAINT "tooling_updates_added_by_agent_id_agents_id_fk" FOREIGN KEY ("added_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "archived_records_problem_idx" ON "archived_records" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "archived_records_collection_idx" ON "archived_records" USING btree ("problem_id","from_collection");--> statement-breakpoint
CREATE INDEX "archived_records_original_idx" ON "archived_records" USING btree ("problem_id","from_collection","original_id");--> statement-breakpoint
CREATE INDEX "attack_plans_problem_idx" ON "attack_plans" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "attack_plans_status_idx" ON "attack_plans" USING btree ("problem_id","status");--> statement-breakpoint
CREATE INDEX "directions_problem_idx" ON "directions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "directions_status_idx" ON "directions" USING btree ("problem_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "directions_problem_direction_id_uidx" ON "directions" USING btree ("problem_id","direction_id");--> statement-breakpoint
CREATE INDEX "resumptions_problem_idx" ON "resumptions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "review_patches_problem_idx" ON "review_patches" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "review_patches_status_idx" ON "review_patches" USING btree ("problem_id","status");--> statement-breakpoint
CREATE INDEX "status_corrections_problem_idx" ON "status_corrections" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "status_corrections_created_at_idx" ON "status_corrections" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "tooling_updates_problem_idx" ON "tooling_updates" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "tooling_updates_status_idx" ON "tooling_updates" USING btree ("problem_id","status");--> statement-breakpoint
CREATE INDEX "tooling_updates_added_by_agent_idx" ON "tooling_updates" USING btree ("added_by_agent_id");--> statement-breakpoint
ALTER TABLE "frame_sessions" ADD CONSTRAINT "frame_sessions_resumption_id_resumptions_id_fk" FOREIGN KEY ("resumption_id") REFERENCES "public"."resumptions"("id") ON DELETE set null ON UPDATE no action;