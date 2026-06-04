ALTER TYPE "public"."dedup_match_type" ADD VALUE 'entity_equivalence';--> statement-breakpoint
CREATE TABLE "entity_equivalences" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"entity_a" text NOT NULL,
	"entity_b" text NOT NULL,
	"confidence" numeric(3, 2),
	"rationale" text,
	"asserted_by_agent_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "entity_equiv_no_self" CHECK ("entity_equivalences"."entity_a" <> "entity_equivalences"."entity_b"),
	CONSTRAINT "entity_equiv_confidence_range" CHECK ("entity_equivalences"."confidence" IS NULL OR ("entity_equivalences"."confidence" >= 0 AND "entity_equivalences"."confidence" <= 1))
);
--> statement-breakpoint
CREATE TABLE "property_equivalences" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"property_a" text NOT NULL,
	"property_b" text NOT NULL,
	"confidence" numeric(3, 2),
	"rationale" text,
	"asserted_by_agent_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "property_equiv_no_self" CHECK ("property_equivalences"."property_a" <> "property_equivalences"."property_b"),
	CONSTRAINT "property_equiv_confidence_range" CHECK ("property_equivalences"."confidence" IS NULL OR ("property_equivalences"."confidence" >= 0 AND "property_equivalences"."confidence" <= 1))
);
--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "subject" text;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "predicate" text;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "object" text;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "subject" text;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "predicate" text;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "object" text;--> statement-breakpoint
ALTER TABLE "entity_equivalences" ADD CONSTRAINT "entity_equivalences_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_equivalences" ADD CONSTRAINT "entity_equivalences_asserted_by_agent_id_agents_id_fk" FOREIGN KEY ("asserted_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_equivalences" ADD CONSTRAINT "property_equivalences_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_equivalences" ADD CONSTRAINT "property_equivalences_asserted_by_agent_id_agents_id_fk" FOREIGN KEY ("asserted_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entity_equiv_problem_idx" ON "entity_equivalences" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "entity_equiv_entity_a_idx" ON "entity_equivalences" USING btree ("problem_id","entity_a");--> statement-breakpoint
CREATE INDEX "entity_equiv_entity_b_idx" ON "entity_equivalences" USING btree ("problem_id","entity_b");--> statement-breakpoint
CREATE UNIQUE INDEX "entity_equiv_pair_uniq" ON "entity_equivalences" USING btree ("problem_id","entity_a","entity_b");--> statement-breakpoint
CREATE INDEX "property_equiv_problem_idx" ON "property_equivalences" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "property_equiv_property_a_idx" ON "property_equivalences" USING btree ("problem_id","property_a");--> statement-breakpoint
CREATE INDEX "property_equiv_property_b_idx" ON "property_equivalences" USING btree ("problem_id","property_b");--> statement-breakpoint
CREATE UNIQUE INDEX "property_equiv_pair_uniq" ON "property_equivalences" USING btree ("problem_id","property_a","property_b");