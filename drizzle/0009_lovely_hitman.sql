CREATE TYPE "public"."claim_relationship_type" AS ENUM('implies', 'depends_on', 'supports', 'contradicts', 'specializes', 'refines');--> statement-breakpoint
CREATE TYPE "public"."clause_status" AS ENUM('CS:SAT', 'CS:VIO', 'CS:UCK', 'CS:UPV');--> statement-breakpoint
CREATE TYPE "public"."clause_type" AS ENUM('CL:UNV', 'CL:EXT', 'CL:POST', 'CL:INV', 'CL:PRE');--> statement-breakpoint
CREATE TYPE "public"."composition_pattern" AS ENUM('CP-1', 'CP-2', 'CP-3', 'CP-4', 'CP-5', 'CP-6');--> statement-breakpoint
CREATE TYPE "public"."evidence_type" AS ENUM('E:PRF', 'E:CMP', 'E:ENM', 'E:REF', 'E:DRV', 'E:WIT', 'E:RCL', 'E:HEU', 'E:AUT', 'E:CTR', 'E:NIL');--> statement-breakpoint
CREATE TYPE "public"."fact_kind" AS ENUM('given', 'definitional', 'constraint', 'derived');--> statement-breakpoint
CREATE TYPE "public"."formal_model_status" AS ENUM('Proved', 'Framework', 'Speculative');--> statement-breakpoint
CREATE TYPE "public"."formal_model_type" AS ENUM('presheaf', 'spectral-sheaf', 'cohomology', 'galois-arithmetic', 'variance-collapse', 'solution-profile', 'other');--> statement-breakpoint
CREATE TYPE "public"."formalization_level" AS ENUM('FL-0', 'FL-1', 'FL-2', 'FL-3', 'FL-4');--> statement-breakpoint
CREATE TYPE "public"."frontier_status" AS ENUM('FR:UNT', 'FR:VIA', 'FR:PRM', 'FR:DED', 'FR:BLK', 'FR:RTY');--> statement-breakpoint
CREATE TYPE "public"."gate_code" AS ENUM('GT-1', 'GT-2', 'GT-3', 'GT-4', 'GT-5');--> statement-breakpoint
CREATE TYPE "public"."lifecycle_phase" AS ENUM('ACT', 'CTD', 'SUP', 'VAC');--> statement-breakpoint
CREATE TYPE "public"."node_verdict" AS ENUM('PROVED', 'CONFIRMED', 'PLAUSIBLE', 'IMPLAUSIBLE', 'REFUTED', 'UNDETERMINED', 'UNREACHABLE');--> statement-breakpoint
CREATE TYPE "public"."novelty_code" AS ENUM('NV:NEW', 'NV:VAR', 'NV:RTY', 'NV:ISO');--> statement-breakpoint
CREATE TYPE "public"."obstruction_kind" AS ENUM('Algebraic', 'NumberTheoretic', 'Combinatorial', 'Computational', 'Cohomological', 'Spectral');--> statement-breakpoint
CREATE TYPE "public"."obstruction_severity" AS ENUM('Blocking', 'Partial');--> statement-breakpoint
CREATE TYPE "public"."peer_review_status" AS ENUM('peer-reviewed', 'preprint', 'unpublished', 'database', 'synthesis');--> statement-breakpoint
CREATE TYPE "public"."problem_verdict" AS ENUM('V:SOL', 'V:RUV', 'V:IMP', 'V:ENC', 'V:OPN', 'V:UNA');--> statement-breakpoint
CREATE TYPE "public"."quality_status" AS ENUM('VRF', 'RCL', 'ASR', 'DRV', 'CNJ', 'UNK', 'OPN', 'RFT');--> statement-breakpoint
CREATE TYPE "public"."reduction_direction" AS ENUM('Sufficient', 'Necessary', 'Equivalent');--> statement-breakpoint
CREATE TYPE "public"."strategy_type" AS ENUM('ST:CON', 'ST:RED', 'ST:DEC', 'ST:SEA', 'ST:PRB', 'ST:ALG', 'ST:OBS', 'ST:BND', 'ST:ANA', 'ST:DEL', 'ST:VER');--> statement-breakpoint
CREATE TYPE "public"."termination_reason" AS ENUM('TM-1', 'TM-2', 'TM-3', 'TM-4', 'TM-5', 'TM-6');--> statement-breakpoint
CREATE TYPE "public"."tool_class" AS ENUM('TL:CAS', 'TL:FV', 'TL:LIT', 'TL:SAT', 'TL:STO');--> statement-breakpoint
CREATE TYPE "public"."trial_outcome" AS ENUM('TO:SOL', 'TO:PAR', 'TO:FAL', 'TO:EXC', 'TO:DEF', 'TO:SUP');--> statement-breakpoint
CREATE TYPE "public"."watch_effect" AS ENUM('solves-problem', 'unblocks-direction', 'excludes-direction', 'advances-frontier', 'confirms-fact', 'refutes-fact');--> statement-breakpoint
CREATE TYPE "public"."watch_status" AS ENUM('pending', 'triggered', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."watch_trigger_kind" AS ENUM('object-found', 'object-excluded', 'frontier-advance', 'peer-review', 'new-construction', 'other');--> statement-breakpoint
CREATE TABLE "claim_relationships" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"from_claim_id" text NOT NULL,
	"to_claim_id" text NOT NULL,
	"type" "claim_relationship_type" NOT NULL,
	"rationale" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "claim_relationships_no_self_ref" CHECK ("claim_relationships"."from_claim_id" <> "claim_relationships"."to_claim_id")
);
--> statement-breakpoint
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
);
--> statement-breakpoint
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
);
--> statement-breakpoint
CREATE TABLE "constructions" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"name" text NOT NULL,
	"input_spec" text NOT NULL,
	"output_spec" text NOT NULL,
	"method" text NOT NULL,
	"coverage" text NOT NULL,
	"operator" text,
	"failure_at" jsonb,
	"reference_ids" text[],
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "formal_models" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"model_type" "formal_model_type" NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "formal_model_status" NOT NULL,
	"verification" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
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
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "frame_sessions_confidence_range" CHECK ("frame_sessions"."confidence" IS NULL OR ("frame_sessions"."confidence" >= 0 AND "frame_sessions"."confidence" <= 1))
);
--> statement-breakpoint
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
);
--> statement-breakpoint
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
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "observations_no_weak_monitor_evidence" CHECK ("observations"."evidence_type" NOT IN ('E:HEU', 'E:NIL'))
);
--> statement-breakpoint
CREATE TABLE "obstructions" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"claim_id" text,
	"kind" "obstruction_kind" NOT NULL,
	"description" text NOT NULL,
	"formal_statement" text NOT NULL,
	"severity" "obstruction_severity" NOT NULL,
	"blocks" text[] NOT NULL,
	"quality_status" "quality_status" DEFAULT 'VRF' NOT NULL,
	"evidence_type" "evidence_type" DEFAULT 'E:PRF' NOT NULL,
	"verified_by" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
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
);
--> statement-breakpoint
CREATE TABLE "reductions" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"from" text NOT NULL,
	"to" text NOT NULL,
	"direction" "reduction_direction" NOT NULL,
	"reference_work_id" text,
	"note" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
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
);
--> statement-breakpoint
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
);
--> statement-breakpoint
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
);
--> statement-breakpoint
ALTER TABLE "facts" ALTER COLUMN "kind" SET DATA TYPE "public"."fact_kind" USING "kind"::text::"public"."fact_kind";--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "quality_status" "quality_status" DEFAULT 'ASR' NOT NULL;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "lifecycle_phase" "lifecycle_phase" DEFAULT 'ACT' NOT NULL;--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "evidence_type" "evidence_type" DEFAULT 'E:HEU' NOT NULL;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "epistemic_category" "claim_kind";--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "derived_from_fact_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "provisional" boolean DEFAULT false NOT NULL;--> statement-breakpoint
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
ALTER TABLE "works" ADD COLUMN "peer_review" "peer_review_status";--> statement-breakpoint
ALTER TABLE "claim_relationships" ADD CONSTRAINT "claim_relationships_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_relationships" ADD CONSTRAINT "claim_relationships_from_claim_id_claims_id_fk" FOREIGN KEY ("from_claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_relationships" ADD CONSTRAINT "claim_relationships_to_claim_id_claims_id_fk" FOREIGN KEY ("to_claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clause_status_updates" ADD CONSTRAINT "clause_status_updates_clause_id_clauses_id_fk" FOREIGN KEY ("clause_id") REFERENCES "public"."clauses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clauses" ADD CONSTRAINT "clauses_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clauses" ADD CONSTRAINT "clauses_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "constructions" ADD CONSTRAINT "constructions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "formal_models" ADD CONSTRAINT "formal_models_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frame_sessions" ADD CONSTRAINT "frame_sessions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frame_sessions" ADD CONSTRAINT "frame_sessions_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_records" ADD CONSTRAINT "gate_records_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_records" ADD CONSTRAINT "gate_records_session_id_frame_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_records" ADD CONSTRAINT "gate_records_clause_id_clauses_id_fk" FOREIGN KEY ("clause_id") REFERENCES "public"."clauses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "limitations" ADD CONSTRAINT "limitations_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "limitations" ADD CONSTRAINT "limitations_hypothesis_id_claims_id_fk" FOREIGN KEY ("hypothesis_id") REFERENCES "public"."claims"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "limitations" ADD CONSTRAINT "limitations_created_by_agent_id_agents_id_fk" FOREIGN KEY ("created_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_watch_id_watch_conditions_id_fk" FOREIGN KEY ("watch_id") REFERENCES "public"."watch_conditions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obstructions" ADD CONSTRAINT "obstructions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obstructions" ADD CONSTRAINT "obstructions_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD CONSTRAINT "proposed_trials_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD CONSTRAINT "proposed_trials_session_id_frame_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reductions" ADD CONSTRAINT "reductions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reductions" ADD CONSTRAINT "reductions_reference_work_id_works_id_fk" FOREIGN KEY ("reference_work_id") REFERENCES "public"."works"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "structural_scans" ADD CONSTRAINT "structural_scans_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "structural_scans" ADD CONSTRAINT "structural_scans_session_id_frame_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trials" ADD CONSTRAINT "trials_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trials" ADD CONSTRAINT "trials_frame_session_id_frame_sessions_id_fk" FOREIGN KEY ("frame_session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trials" ADD CONSTRAINT "trials_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trials" ADD CONSTRAINT "trials_proposal_id_proposed_trials_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposed_trials"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watch_conditions" ADD CONSTRAINT "watch_conditions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claim_relationships_problem_idx" ON "claim_relationships" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "claim_relationships_from_idx" ON "claim_relationships" USING btree ("from_claim_id");--> statement-breakpoint
CREATE INDEX "claim_relationships_to_idx" ON "claim_relationships" USING btree ("to_claim_id");--> statement-breakpoint
CREATE UNIQUE INDEX "claim_relationships_uniq" ON "claim_relationships" USING btree ("problem_id","from_claim_id","to_claim_id","type");--> statement-breakpoint
CREATE INDEX "clause_status_updates_clause_idx" ON "clause_status_updates" USING btree ("clause_id");--> statement-breakpoint
CREATE INDEX "clause_status_updates_at_idx" ON "clause_status_updates" USING btree ("at");--> statement-breakpoint
CREATE INDEX "clauses_problem_idx" ON "clauses" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "clauses_claim_idx" ON "clauses" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "clauses_status_idx" ON "clauses" USING btree ("problem_id","status");--> statement-breakpoint
CREATE INDEX "clauses_node_verdict_idx" ON "clauses" USING btree ("problem_id","node_verdict");--> statement-breakpoint
CREATE INDEX "constructions_problem_idx" ON "constructions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "constructions_operator_idx" ON "constructions" USING btree ("operator");--> statement-breakpoint
CREATE INDEX "formal_models_problem_idx" ON "formal_models" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "formal_models_status_idx" ON "formal_models" USING btree ("problem_id","status");--> statement-breakpoint
CREATE INDEX "frame_sessions_problem_idx" ON "frame_sessions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "frame_sessions_started_at_idx" ON "frame_sessions" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "gate_records_problem_idx" ON "gate_records" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "gate_records_session_idx" ON "gate_records" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "gate_records_clause_idx" ON "gate_records" USING btree ("clause_id");--> statement-breakpoint
CREATE INDEX "gate_records_gate_idx" ON "gate_records" USING btree ("problem_id","gate");--> statement-breakpoint
CREATE INDEX "limitations_problem_idx" ON "limitations" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "limitations_hypothesis_idx" ON "limitations" USING btree ("hypothesis_id");--> statement-breakpoint
CREATE INDEX "observations_problem_idx" ON "observations" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "observations_watch_idx" ON "observations" USING btree ("watch_id");--> statement-breakpoint
CREATE INDEX "observations_observed_at_idx" ON "observations" USING btree ("observed_at");--> statement-breakpoint
CREATE INDEX "obstructions_problem_idx" ON "obstructions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "obstructions_claim_idx" ON "obstructions" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "obstructions_severity_idx" ON "obstructions" USING btree ("problem_id","severity");--> statement-breakpoint
CREATE INDEX "proposed_trials_problem_idx" ON "proposed_trials" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "proposed_trials_session_idx" ON "proposed_trials" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "proposed_trials_direction_idx" ON "proposed_trials" USING btree ("problem_id","direction_id");--> statement-breakpoint
CREATE INDEX "proposed_trials_frontier_idx" ON "proposed_trials" USING btree ("problem_id","frontier");--> statement-breakpoint
CREATE INDEX "reductions_problem_idx" ON "reductions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "reductions_direction_idx" ON "reductions" USING btree ("problem_id","direction");--> statement-breakpoint
CREATE INDEX "structural_scans_problem_idx" ON "structural_scans" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "structural_scans_session_idx" ON "structural_scans" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "trials_problem_idx" ON "trials" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "trials_frame_session_idx" ON "trials" USING btree ("frame_session_id");--> statement-breakpoint
CREATE INDEX "trials_proposal_idx" ON "trials" USING btree ("proposal_id");--> statement-breakpoint
CREATE INDEX "trials_discharges_idx" ON "trials" USING btree ("problem_id","discharges");--> statement-breakpoint
CREATE INDEX "trials_outcome_idx" ON "trials" USING btree ("problem_id","outcome");--> statement-breakpoint
CREATE INDEX "watch_conditions_problem_idx" ON "watch_conditions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "watch_conditions_status_idx" ON "watch_conditions" USING btree ("problem_id","status");--> statement-breakpoint
CREATE INDEX "watch_conditions_trigger_kind_idx" ON "watch_conditions" USING btree ("problem_id","trigger_kind");--> statement-breakpoint
CREATE INDEX "claims_quality_state_idx" ON "claims" USING btree ("problem_id","quality_status","lifecycle_phase");--> statement-breakpoint
CREATE INDEX "facts_kind_idx" ON "facts" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "problems_problem_verdict_idx" ON "problems" USING btree ("problem_verdict");--> statement-breakpoint
CREATE INDEX "works_peer_review_idx" ON "works" USING btree ("peer_review");--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_legal_frame_state" CHECK (("claims"."quality_status" <> 'UNK' OR "claims"."lifecycle_phase" = 'ACT')
        AND ("claims"."quality_status" <> 'OPN' OR "claims"."lifecycle_phase" IN ('ACT', 'SUP'))
        AND ("claims"."quality_status" <> 'RFT' OR "claims"."lifecycle_phase" = 'SUP'));--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_derived_requires_sources" CHECK ("facts"."kind" <> 'derived' OR cardinality("facts"."derived_from_fact_ids") > 0);--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_verdict_confidence_range" CHECK ("problems"."verdict_confidence" >= 0 AND "problems"."verdict_confidence" <= 1);--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_solved_requires_full_confidence" CHECK ("problems"."problem_verdict" <> 'V:SOL' OR "problems"."verdict_confidence" = 1);--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_max_depth_range" CHECK ("problems"."max_depth" IS NULL OR "problems"."max_depth" >= 0);