ALTER TYPE "public"."obstruction_severity" ADD VALUE 'Bypass';--> statement-breakpoint
ALTER TYPE "public"."obstruction_severity" ADD VALUE 'OpenBypass';--> statement-breakpoint
ALTER TABLE "obstructions" ADD COLUMN "blocking_strength" numeric(3, 2);--> statement-breakpoint
ALTER TABLE "obstructions" ADD COLUMN "defeats" text[] DEFAULT '{}'::text[] NOT NULL;