CREATE TYPE "public"."dedup_review_outcome" AS ENUM('merged', 'kept_distinct');--> statement-breakpoint
ALTER TABLE "deduplication_results" ADD COLUMN "review_outcome" "dedup_review_outcome";--> statement-breakpoint
ALTER TABLE "deduplication_results" ADD COLUMN "reviewed_by_agent_id" text;--> statement-breakpoint
ALTER TABLE "deduplication_results" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deduplication_results" ADD COLUMN "review_note" text;--> statement-breakpoint
ALTER TABLE "deduplication_results" ADD CONSTRAINT "deduplication_results_reviewed_by_agent_id_agents_id_fk" FOREIGN KEY ("reviewed_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dedup_results_pending_idx" ON "deduplication_results" USING btree ("human_review_required","review_outcome");