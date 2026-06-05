CREATE TYPE "public"."clause_type" AS ENUM('CL:UNV', 'CL:EXT', 'CL:POST', 'CL:INV', 'CL:PRE');--> statement-breakpoint
CREATE TYPE "public"."clause_status" AS ENUM('CS:SAT', 'CS:VIO', 'CS:UCK', 'CS:UPV');--> statement-breakpoint
CREATE TYPE "public"."problem_verdict" AS ENUM('V:SOL', 'V:RUV', 'V:IMP', 'V:ENC', 'V:OPN', 'V:UNA');--> statement-breakpoint
CREATE TYPE "public"."node_verdict" AS ENUM('PROVED', 'CONFIRMED', 'PLAUSIBLE', 'IMPLAUSIBLE', 'REFUTED', 'UNDETERMINED', 'UNREACHABLE');--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "statement" text;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "formalization_level" text;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "context" jsonb;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "assumptions" jsonb;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "rules" jsonb;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "constants" jsonb;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "interpretations" jsonb;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "model" jsonb;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "max_depth" integer;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "problem_verdict" "problem_verdict" DEFAULT 'V:UNA' NOT NULL;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "verdict_confidence" numeric(3, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "verdict_basis" text;--> statement-breakpoint
CREATE TABLE "clauses" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"claim_id" text,
	"type" "clause_type" NOT NULL,
	"statement" text NOT NULL,
	"status" "clause_status" DEFAULT 'CS:UCK' NOT NULL,
	"verdict_critical" boolean NOT NULL,
	"evidence" "evidence_type",
	"node_verdict" "node_verdict",
	"note" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);--> statement-breakpoint
CREATE TABLE "clause_status_updates" (
	"id" text PRIMARY KEY NOT NULL,
	"clause_id" text NOT NULL,
	"previous_status" "clause_status",
	"status" "clause_status" NOT NULL,
	"evidence" "evidence_type",
	"tool_ref" text,
	"note" text,
	"at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_verdict_confidence_range" CHECK ("problems"."verdict_confidence" >= 0 AND "problems"."verdict_confidence" <= 1);--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_solved_requires_full_confidence" CHECK ("problems"."problem_verdict" <> 'V:SOL' OR "problems"."verdict_confidence" = 1);--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_max_depth_range" CHECK ("problems"."max_depth" IS NULL OR "problems"."max_depth" >= 0);--> statement-breakpoint
ALTER TABLE "clauses" ADD CONSTRAINT "clauses_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clauses" ADD CONSTRAINT "clauses_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clause_status_updates" ADD CONSTRAINT "clause_status_updates_clause_id_clauses_id_fk" FOREIGN KEY ("clause_id") REFERENCES "public"."clauses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "problems_problem_verdict_idx" ON "problems" USING btree ("problem_verdict");--> statement-breakpoint
CREATE INDEX "clauses_problem_idx" ON "clauses" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "clauses_claim_idx" ON "clauses" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "clauses_status_idx" ON "clauses" USING btree ("problem_id","status");--> statement-breakpoint
CREATE INDEX "clauses_node_verdict_idx" ON "clauses" USING btree ("problem_id","node_verdict");--> statement-breakpoint
CREATE INDEX "clause_status_updates_clause_idx" ON "clause_status_updates" USING btree ("clause_id");--> statement-breakpoint
CREATE INDEX "clause_status_updates_at_idx" ON "clause_status_updates" USING btree ("at");
