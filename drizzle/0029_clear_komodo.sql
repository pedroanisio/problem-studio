ALTER TABLE "gate_records" ADD COLUMN "trial_id" text;--> statement-breakpoint
ALTER TABLE "gate_records" ADD CONSTRAINT "gate_records_trial_id_trials_id_fk" FOREIGN KEY ("trial_id") REFERENCES "public"."trials"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gate_records_trial_idx" ON "gate_records" USING btree ("trial_id");