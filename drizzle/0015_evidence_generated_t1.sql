ALTER TYPE "public"."evidence_kind" ADD VALUE 'computation';--> statement-breakpoint
ALTER TYPE "public"."evidence_kind" ADD VALUE 'enumeration';--> statement-breakpoint
ALTER TYPE "public"."evidence_kind" ADD VALUE 'witness';--> statement-breakpoint
ALTER TABLE "evidence" DROP CONSTRAINT "evidence_anchor_present";--> statement-breakpoint
ALTER TABLE "evidence" ALTER COLUMN "work_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_anchor_present" CHECK ("evidence"."quotation_id" IS NOT NULL OR "evidence"."locator" IS NOT NULL OR "evidence"."extracted_text" IS NOT NULL OR "evidence"."note" IS NOT NULL);