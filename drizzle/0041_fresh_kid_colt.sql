ALTER TABLE "claim_relationships" ADD COLUMN "conflict_resolution" text;--> statement-breakpoint
ALTER TABLE "claim_relationships" ADD COLUMN "conflict_resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "quarantined" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "min_strength" "evidence_strength";