ALTER TABLE "quotations" ADD COLUMN "source_locator" jsonb;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "resolved_match" boolean;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "resolved_digest" text;