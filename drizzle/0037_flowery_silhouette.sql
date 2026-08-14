CREATE TYPE "public"."evidence_lifecycle" AS ENUM('valid', 'voided');--> statement-breakpoint
CREATE TYPE "public"."evidence_strength" AS ENUM('witnessed', 'checked', 'measured', 'cited');--> statement-breakpoint
ALTER TABLE "citations" ADD COLUMN "read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "falsifier" text;--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "strength" "evidence_strength";--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "environment" jsonb;--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "lifecycle" "evidence_lifecycle" DEFAULT 'valid' NOT NULL;--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "voided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "void_note" text;--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "certificate_ref" text;--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "certificate_manifest_root" text;