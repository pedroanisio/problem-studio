ALTER TABLE "proposed_trials" ADD COLUMN "superseded_by" text;--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD COLUMN "supersede_reason" text;--> statement-breakpoint
CREATE INDEX "proposed_trials_superseded_idx" ON "proposed_trials" USING btree ("problem_id","superseded_at");