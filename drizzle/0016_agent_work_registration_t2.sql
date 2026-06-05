ALTER TYPE "public"."work_kind" ADD VALUE 'code-repository' BEFORE 'other';--> statement-breakpoint
ALTER TYPE "public"."work_kind" ADD VALUE 'database' BEFORE 'other';--> statement-breakpoint
ALTER TYPE "public"."work_kind" ADD VALUE 'unpublished' BEFORE 'other';--> statement-breakpoint
ALTER TABLE "agents" ALTER COLUMN "first_seen" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ALTER COLUMN "last_seen" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "model" text;