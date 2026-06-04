CREATE TYPE "public"."ontology_axiom_type" AS ENUM('entity_equivalence', 'property_equivalence', 'entity_subsumption', 'property_subsumption', 'domain', 'range', 'disjoint_with');--> statement-breakpoint
CREATE TYPE "public"."reasoning_inference_type" AS ENUM('entity_equivalence', 'property_equivalence', 'entity_subsumption', 'property_subsumption', 'domain', 'range', 'shacl_violation');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('pending', 'accepted', 'rejected');--> statement-breakpoint
CREATE TABLE "canonical_triple_candidates" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"source_table" text NOT NULL,
	"source_id" text,
	"statement" text NOT NULL,
	"subject" text NOT NULL,
	"predicate" text NOT NULL,
	"object" text,
	"confidence" numeric(3, 2) NOT NULL,
	"extraction_method" text NOT NULL,
	"rationale" text,
	"source_span" text,
	"status" "review_status" DEFAULT 'pending' NOT NULL,
	"reviewed_by_agent_id" text,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"applied_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "canonical_triple_candidates_confidence_range" CHECK ("canonical_triple_candidates"."confidence" >= 0 AND "canonical_triple_candidates"."confidence" <= 1)
);
--> statement-breakpoint
CREATE TABLE "ontology_axioms" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"axiom_type" "ontology_axiom_type" NOT NULL,
	"subject" text NOT NULL,
	"predicate" text NOT NULL,
	"object" text NOT NULL,
	"confidence" numeric(3, 2),
	"rationale" text,
	"asserted_by_agent_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ontology_axioms_confidence_range" CHECK ("ontology_axioms"."confidence" IS NULL OR ("ontology_axioms"."confidence" >= 0 AND "ontology_axioms"."confidence" <= 1))
);
--> statement-breakpoint
CREATE TABLE "reasoning_inferences" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"inference_type" "reasoning_inference_type" NOT NULL,
	"subject" text NOT NULL,
	"predicate" text NOT NULL,
	"object" text NOT NULL,
	"confidence" numeric(3, 2) NOT NULL,
	"reasoner" text NOT NULL,
	"explanation" text NOT NULL,
	"supporting_axiom_ids" text[],
	"status" "review_status" DEFAULT 'pending' NOT NULL,
	"propagated_to_table" text,
	"propagated_to_id" text,
	"reviewed_by_agent_id" text,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "reasoning_inferences_confidence_range" CHECK ("reasoning_inferences"."confidence" >= 0 AND "reasoning_inferences"."confidence" <= 1)
);
--> statement-breakpoint
ALTER TABLE "canonical_triple_candidates" ADD CONSTRAINT "canonical_triple_candidates_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canonical_triple_candidates" ADD CONSTRAINT "canonical_triple_candidates_reviewed_by_agent_id_agents_id_fk" FOREIGN KEY ("reviewed_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ontology_axioms" ADD CONSTRAINT "ontology_axioms_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ontology_axioms" ADD CONSTRAINT "ontology_axioms_asserted_by_agent_id_agents_id_fk" FOREIGN KEY ("asserted_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reasoning_inferences" ADD CONSTRAINT "reasoning_inferences_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reasoning_inferences" ADD CONSTRAINT "reasoning_inferences_reviewed_by_agent_id_agents_id_fk" FOREIGN KEY ("reviewed_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "canonical_triple_candidates_problem_idx" ON "canonical_triple_candidates" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "canonical_triple_candidates_source_idx" ON "canonical_triple_candidates" USING btree ("source_table","source_id");--> statement-breakpoint
CREATE INDEX "canonical_triple_candidates_status_idx" ON "canonical_triple_candidates" USING btree ("problem_id","status");--> statement-breakpoint
CREATE INDEX "ontology_axioms_problem_idx" ON "ontology_axioms" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "ontology_axioms_type_idx" ON "ontology_axioms" USING btree ("problem_id","axiom_type");--> statement-breakpoint
CREATE INDEX "ontology_axioms_subject_idx" ON "ontology_axioms" USING btree ("problem_id","subject");--> statement-breakpoint
CREATE UNIQUE INDEX "ontology_axioms_uniq" ON "ontology_axioms" USING btree ("problem_id","axiom_type","subject","predicate","object");--> statement-breakpoint
CREATE INDEX "reasoning_inferences_problem_idx" ON "reasoning_inferences" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "reasoning_inferences_type_idx" ON "reasoning_inferences" USING btree ("problem_id","inference_type");--> statement-breakpoint
CREATE INDEX "reasoning_inferences_status_idx" ON "reasoning_inferences" USING btree ("problem_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "reasoning_inferences_uniq" ON "reasoning_inferences" USING btree ("problem_id","inference_type","subject","predicate","object");