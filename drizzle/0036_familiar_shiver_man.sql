ALTER TABLE "claims" ADD COLUMN "assumptions" jsonb;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "valid_from" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "valid_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "verifications" ADD COLUMN "verifier_ref" text;--> statement-breakpoint
ALTER TABLE "verifications" ADD COLUMN "verifier_manifest_root" text;