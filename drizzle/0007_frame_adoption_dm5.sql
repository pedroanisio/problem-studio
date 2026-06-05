CREATE TYPE "public"."strategy_type" AS ENUM('ST:CON', 'ST:RED', 'ST:DEC', 'ST:SEA', 'ST:PRB', 'ST:ALG', 'ST:OBS', 'ST:BND', 'ST:ANA', 'ST:DEL', 'ST:VER');--> statement-breakpoint
CREATE TYPE "public"."trial_outcome" AS ENUM('TO:SOL', 'TO:PAR', 'TO:FAL', 'TO:EXC', 'TO:DEF', 'TO:SUP');--> statement-breakpoint
CREATE TYPE "public"."novelty_code" AS ENUM('NV:NEW', 'NV:VAR', 'NV:RTY', 'NV:ISO');--> statement-breakpoint
CREATE TYPE "public"."frontier_status" AS ENUM('FR:UNT', 'FR:VIA', 'FR:PRM', 'FR:DED', 'FR:BLK', 'FR:RTY');--> statement-breakpoint
CREATE TYPE "public"."tool_class" AS ENUM('TL:CAS', 'TL:FV', 'TL:LIT', 'TL:SAT', 'TL:STO');--> statement-breakpoint
CREATE TYPE "public"."gate_code" AS ENUM('GT-1', 'GT-2', 'GT-3', 'GT-4', 'GT-5');--> statement-breakpoint
CREATE TYPE "public"."formalization_level" AS ENUM('FL-0', 'FL-1', 'FL-2', 'FL-3', 'FL-4');--> statement-breakpoint
CREATE TYPE "public"."termination_reason" AS ENUM('TM-1', 'TM-2', 'TM-3', 'TM-4', 'TM-5', 'TM-6');--> statement-breakpoint
CREATE TYPE "public"."composition_pattern" AS ENUM('CP-1', 'CP-2', 'CP-3', 'CP-4', 'CP-5', 'CP-6');--> statement-breakpoint
CREATE TABLE "frame_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"formalization_level" "formalization_level" NOT NULL,
	"tools_available" text[] DEFAULT '{}'::text[] NOT NULL,
	"tools_unavailable" text[] DEFAULT '{}'::text[] NOT NULL,
	"resource_limits" jsonb,
	"started_at" timestamp with time zone NOT NULL,
	"verdict" "problem_verdict",
	"confidence" numeric(3, 2),
	"change_condition" text,
	"termination_reason" "termination_reason",
	"resumption_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);--> statement-breakpoint
CREATE TABLE "proposed_trials" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"session_id" text,
	"direction_id" text NOT NULL,
	"label" text NOT NULL,
	"strategy_type" "strategy_type" NOT NULL,
	"basis" text NOT NULL,
	"novelty" "novelty_code" NOT NULL,
	"operator" text NOT NULL,
	"composition_pattern" "composition_pattern",
	"target_clauses" text[] DEFAULT '{}'::text[] NOT NULL,
	"prerequisites" text[] DEFAULT '{}'::text[] NOT NULL,
	"planned_steps" text[] NOT NULL,
	"tool_needs" text[] DEFAULT '{}'::text[] NOT NULL,
	"expected_leverage" text NOT NULL,
	"risk" text NOT NULL,
	"frontier" "frontier_status" NOT NULL,
	"depends_on" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);--> statement-breakpoint
CREATE TABLE "trials" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"frame_session_id" text,
	"studio_id" text,
	"parent" text,
	"agent_id" text NOT NULL,
	"timestamp" timestamp with time zone NOT NULL,
	"targets" text[] DEFAULT '{}'::text[] NOT NULL,
	"discharges" text,
	"proposal_id" text,
	"strategy" jsonb NOT NULL,
	"execution" jsonb NOT NULL,
	"outcome" "trial_outcome" NOT NULL,
	"failure_mode" jsonb,
	"insights" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"residue" jsonb,
	"supersedes" text,
	"blocked_by" text[] DEFAULT '{}'::text[] NOT NULL,
	"provenance" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);--> statement-breakpoint
CREATE TABLE "gate_records" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"session_id" text,
	"clause_id" text,
	"gate" "gate_code" NOT NULL,
	"tool" "tool_class" NOT NULL,
	"query" text NOT NULL,
	"result" text NOT NULL,
	"produces_evidence" "evidence_type",
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);--> statement-breakpoint
CREATE TABLE "structural_scans" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"session_id" text,
	"s_tuple" jsonb NOT NULL,
	"operator_assessments" jsonb NOT NULL,
	"gbo_analysis" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ranked_candidates" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);--> statement-breakpoint
ALTER TABLE "frame_sessions" ADD CONSTRAINT "frame_sessions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frame_sessions" ADD CONSTRAINT "frame_sessions_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frame_sessions" ADD CONSTRAINT "frame_sessions_confidence_range" CHECK ("frame_sessions"."confidence" IS NULL OR ("frame_sessions"."confidence" >= 0 AND "frame_sessions"."confidence" <= 1));--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD CONSTRAINT "proposed_trials_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD CONSTRAINT "proposed_trials_session_id_frame_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trials" ADD CONSTRAINT "trials_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trials" ADD CONSTRAINT "trials_frame_session_id_frame_sessions_id_fk" FOREIGN KEY ("frame_session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trials" ADD CONSTRAINT "trials_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trials" ADD CONSTRAINT "trials_proposal_id_proposed_trials_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposed_trials"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_records" ADD CONSTRAINT "gate_records_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_records" ADD CONSTRAINT "gate_records_session_id_frame_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_records" ADD CONSTRAINT "gate_records_clause_id_clauses_id_fk" FOREIGN KEY ("clause_id") REFERENCES "public"."clauses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "structural_scans" ADD CONSTRAINT "structural_scans_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "structural_scans" ADD CONSTRAINT "structural_scans_session_id_frame_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "frame_sessions_problem_idx" ON "frame_sessions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "frame_sessions_started_at_idx" ON "frame_sessions" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "proposed_trials_problem_idx" ON "proposed_trials" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "proposed_trials_session_idx" ON "proposed_trials" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "proposed_trials_direction_idx" ON "proposed_trials" USING btree ("problem_id","direction_id");--> statement-breakpoint
CREATE INDEX "proposed_trials_frontier_idx" ON "proposed_trials" USING btree ("problem_id","frontier");--> statement-breakpoint
CREATE INDEX "trials_problem_idx" ON "trials" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "trials_frame_session_idx" ON "trials" USING btree ("frame_session_id");--> statement-breakpoint
CREATE INDEX "trials_proposal_idx" ON "trials" USING btree ("proposal_id");--> statement-breakpoint
CREATE INDEX "trials_discharges_idx" ON "trials" USING btree ("problem_id","discharges");--> statement-breakpoint
CREATE INDEX "trials_outcome_idx" ON "trials" USING btree ("problem_id","outcome");--> statement-breakpoint
CREATE INDEX "gate_records_problem_idx" ON "gate_records" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "gate_records_session_idx" ON "gate_records" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "gate_records_clause_idx" ON "gate_records" USING btree ("clause_id");--> statement-breakpoint
CREATE INDEX "gate_records_gate_idx" ON "gate_records" USING btree ("problem_id","gate");--> statement-breakpoint
CREATE INDEX "structural_scans_problem_idx" ON "structural_scans" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "structural_scans_session_idx" ON "structural_scans" USING btree ("session_id");
