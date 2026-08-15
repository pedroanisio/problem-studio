ALTER TYPE "public"."frontier_status" ADD VALUE 'FR:SOL';--> statement-breakpoint
ALTER TABLE "directions" ADD COLUMN "construction_id" text;--> statement-breakpoint
ALTER TABLE "directions" ADD CONSTRAINT "directions_construction_id_constructions_id_fk" FOREIGN KEY ("construction_id") REFERENCES "public"."constructions"("id") ON DELETE set null ON UPDATE no action;