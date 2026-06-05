ALTER TABLE "works" ADD COLUMN "external_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "works_external_id_uq" ON "works" USING btree ("external_id") WHERE "works"."external_id" IS NOT NULL;