CREATE TYPE "public"."quality_status" AS ENUM('VRF', 'RCL', 'ASR', 'DRV', 'CNJ', 'UNK', 'OPN', 'RFT');--> statement-breakpoint
CREATE TYPE "public"."lifecycle_phase" AS ENUM('ACT', 'CTD', 'SUP', 'VAC');--> statement-breakpoint
CREATE TYPE "public"."evidence_type" AS ENUM('E:PRF', 'E:CMP', 'E:ENM', 'E:REF', 'E:DRV', 'E:WIT', 'E:RCL', 'E:HEU', 'E:AUT', 'E:CTR', 'E:NIL');--> statement-breakpoint
CREATE TYPE "public"."claim_relationship_type" AS ENUM('implies', 'depends_on', 'supports', 'contradicts', 'specializes', 'refines');--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "quality_status" "quality_status" DEFAULT 'ASR' NOT NULL;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "lifecycle_phase" "lifecycle_phase" DEFAULT 'ACT' NOT NULL;--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "evidence_type" "evidence_type" DEFAULT 'E:HEU' NOT NULL;--> statement-breakpoint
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
);--> statement-breakpoint
UPDATE "claims"
SET
	"quality_status" = CASE
		WHEN "lifecycle_status" = 'proven' THEN 'VRF'::"quality_status"
		WHEN "lifecycle_status" = 'refuted' THEN 'RFT'::"quality_status"
		WHEN "lifecycle_status" = 'superseded' THEN 'ASR'::"quality_status"
		WHEN "lifecycle_status" = 'assumed' THEN 'CNJ'::"quality_status"
		ELSE 'ASR'::"quality_status"
	END,
	"lifecycle_phase" = CASE
		WHEN "lifecycle_status" IN ('refuted', 'superseded') THEN 'SUP'::"lifecycle_phase"
		ELSE 'ACT'::"lifecycle_phase"
	END,
	"confidence_level" = CASE
		WHEN "lifecycle_status" = 'proven' THEN 'verified'::"confidence_level"
		WHEN "lifecycle_status" = 'assumed' THEN 'low'::"confidence_level"
		ELSE COALESCE("confidence_level", 'high'::"confidence_level")
	END;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_legal_frame_state" CHECK (("quality_status" <> 'UNK' OR "lifecycle_phase" = 'ACT') AND ("quality_status" <> 'OPN' OR "lifecycle_phase" IN ('ACT', 'SUP')) AND ("quality_status" <> 'RFT' OR "lifecycle_phase" = 'SUP'));--> statement-breakpoint
ALTER TABLE "claim_relationships" ADD CONSTRAINT "claim_relationships_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_relationships" ADD CONSTRAINT "claim_relationships_from_claim_id_claims_id_fk" FOREIGN KEY ("from_claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_relationships" ADD CONSTRAINT "claim_relationships_to_claim_id_claims_id_fk" FOREIGN KEY ("to_claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claims_quality_state_idx" ON "claims" USING btree ("problem_id","quality_status","lifecycle_phase");--> statement-breakpoint
CREATE INDEX "claim_relationships_problem_idx" ON "claim_relationships" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "claim_relationships_from_idx" ON "claim_relationships" USING btree ("from_claim_id");--> statement-breakpoint
CREATE INDEX "claim_relationships_to_idx" ON "claim_relationships" USING btree ("to_claim_id");--> statement-breakpoint
CREATE UNIQUE INDEX "claim_relationships_uniq" ON "claim_relationships" USING btree ("problem_id","from_claim_id","to_claim_id","type");
