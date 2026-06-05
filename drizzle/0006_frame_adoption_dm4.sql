CREATE TYPE "public"."obstruction_kind" AS ENUM('Algebraic', 'NumberTheoretic', 'Combinatorial', 'Computational', 'Cohomological', 'Spectral');--> statement-breakpoint
CREATE TYPE "public"."obstruction_severity" AS ENUM('Blocking', 'Partial');--> statement-breakpoint
CREATE TYPE "public"."reduction_direction" AS ENUM('Sufficient', 'Necessary', 'Equivalent');--> statement-breakpoint
CREATE TYPE "public"."formal_model_type" AS ENUM('presheaf', 'spectral-sheaf', 'cohomology', 'galois-arithmetic', 'variance-collapse', 'solution-profile', 'other');--> statement-breakpoint
CREATE TYPE "public"."formal_model_status" AS ENUM('Proved', 'Framework', 'Speculative');--> statement-breakpoint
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
);--> statement-breakpoint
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
);--> statement-breakpoint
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
);--> statement-breakpoint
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
);--> statement-breakpoint
ALTER TABLE "constructions" ADD CONSTRAINT "constructions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obstructions" ADD CONSTRAINT "obstructions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obstructions" ADD CONSTRAINT "obstructions_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reductions" ADD CONSTRAINT "reductions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reductions" ADD CONSTRAINT "reductions_reference_work_id_works_id_fk" FOREIGN KEY ("reference_work_id") REFERENCES "public"."works"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "formal_models" ADD CONSTRAINT "formal_models_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "constructions_problem_idx" ON "constructions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "constructions_operator_idx" ON "constructions" USING btree ("operator");--> statement-breakpoint
CREATE INDEX "obstructions_problem_idx" ON "obstructions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "obstructions_claim_idx" ON "obstructions" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "obstructions_severity_idx" ON "obstructions" USING btree ("problem_id","severity");--> statement-breakpoint
CREATE INDEX "reductions_problem_idx" ON "reductions" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "reductions_direction_idx" ON "reductions" USING btree ("problem_id","direction");--> statement-breakpoint
CREATE INDEX "formal_models_problem_idx" ON "formal_models" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "formal_models_status_idx" ON "formal_models" USING btree ("problem_id","status");
