CREATE TYPE "public"."fact_kind" AS ENUM('given', 'definitional', 'constraint', 'derived');--> statement-breakpoint
CREATE TYPE "public"."peer_review_status" AS ENUM('peer-reviewed', 'preprint', 'unpublished', 'database', 'synthesis');--> statement-breakpoint
CREATE TYPE "public"."watch_trigger_kind" AS ENUM('object-found', 'object-excluded', 'frontier-advance', 'peer-review', 'new-construction', 'other');--> statement-breakpoint
CREATE TYPE "public"."watch_effect" AS ENUM('solves-problem', 'unblocks-direction', 'excludes-direction', 'advances-frontier', 'confirms-fact', 'refutes-fact');--> statement-breakpoint
CREATE TYPE "public"."watch_status" AS ENUM('pending', 'triggered', 'dismissed');--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "peer_review" "peer_review_status";--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "epistemic_category" "claim_kind";--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "derived_from_fact_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "provisional" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "kind_frame" "fact_kind";--> statement-breakpoint
UPDATE "facts"
SET
  "epistemic_category" = "kind",
  "kind_frame" = CASE
    WHEN "kind" = 'definitional' THEN 'definitional'::"fact_kind"
    WHEN "kind" IN ('postulate', 'hypothesis') THEN 'constraint'::"fact_kind"
    ELSE 'given'::"fact_kind"
  END;--> statement-breakpoint
ALTER TABLE "facts" DROP COLUMN "kind";--> statement-breakpoint
ALTER TABLE "facts" RENAME COLUMN "kind_frame" TO "kind";--> statement-breakpoint
ALTER TABLE "facts" ALTER COLUMN "kind" SET NOT NULL;--> statement-breakpoint
CREATE TABLE "watch_conditions" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"watching" text NOT NULL,
	"trigger_kind" "watch_trigger_kind" NOT NULL,
	"predicate" text,
	"effect" "watch_effect" NOT NULL,
	"affects" jsonb NOT NULL,
	"resulting_status" text,
	"watch_sources" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "watch_status" DEFAULT 'pending' NOT NULL,
	"evidence_type_when_triggered" "evidence_type",
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);--> statement-breakpoint
CREATE TABLE "observations" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"watch_id" text NOT NULL,
	"statement" text NOT NULL,
	"evidence_type" "evidence_type" NOT NULL,
	"work_id" text,
	"observed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);--> statement-breakpoint
ALTER TABLE "watch_conditions" ADD CONSTRAINT "watch_conditions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_watch_id_watch_conditions_id_fk" FOREIGN KEY ("watch_id") REFERENCES "public"."watch_conditions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_derived_requires_sources" CHECK ("facts"."kind" <> 'derived' OR cardinality("facts"."derived_from_fact_ids") > 0);--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_no_weak_monitor_evidence" CHECK ("observations"."evidence_type" NOT IN ('E:HEU', 'E:NIL'));--> statement-breakpoint
CREATE INDEX "works_peer_review_idx" ON "works" USING btree ("peer_review");--> statement-breakpoint
CREATE INDEX "facts_kind_idx" ON "facts" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "watch_conditions_problem_idx" ON "watch_conditions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "watch_conditions_status_idx" ON "watch_conditions" USING btree ("problem_id","status");--> statement-breakpoint
CREATE INDEX "watch_conditions_trigger_kind_idx" ON "watch_conditions" USING btree ("problem_id","trigger_kind");--> statement-breakpoint
CREATE INDEX "observations_problem_idx" ON "observations" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "observations_watch_idx" ON "observations" USING btree ("watch_id");--> statement-breakpoint
CREATE INDEX "observations_observed_at_idx" ON "observations" USING btree ("observed_at");
