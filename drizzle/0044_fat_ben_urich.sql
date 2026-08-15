ALTER TABLE "claim_relationships" ADD COLUMN "frame_session_id" text;--> statement-breakpoint
ALTER TABLE "justification_sets" ADD COLUMN "frame_session_id" text;--> statement-breakpoint
ALTER TABLE "justification_sets" ADD CONSTRAINT "justification_sets_frame_session_id_frame_sessions_id_fk" FOREIGN KEY ("frame_session_id") REFERENCES "public"."frame_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claim_relationships_frame_session_idx" ON "claim_relationships" USING btree ("frame_session_id");--> statement-breakpoint
CREATE INDEX "justification_sets_frame_session_idx" ON "justification_sets" USING btree ("frame_session_id");