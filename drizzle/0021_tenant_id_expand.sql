ALTER TABLE "agents" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "archived_records" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "attack_plans" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "canonical_triple_candidates" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "citations" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "claim_audit_log" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "claim_corrections" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "claim_relationships" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "claim_resolutions" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "clause_status_updates" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "clauses" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "constructions" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "deduplication_results" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "directions" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "disputes" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "entity_equivalences" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "fact_relationships" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "formal_models" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "frame_sessions" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "gate_records" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "limitations" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "observations" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "obstructions" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "ontology_axioms" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "problem_fragments" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "property_equivalences" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "reasoning_inferences" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "reductions" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "resumptions" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "review_patches" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "status_corrections" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "structural_scans" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "studios" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "tooling_updates" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "trials" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "verifications" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "watch_conditions" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "archived_records" ADD CONSTRAINT "archived_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attack_plans" ADD CONSTRAINT "attack_plans_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canonical_triple_candidates" ADD CONSTRAINT "canonical_triple_candidates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_audit_log" ADD CONSTRAINT "claim_audit_log_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_corrections" ADD CONSTRAINT "claim_corrections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_relationships" ADD CONSTRAINT "claim_relationships_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_resolutions" ADD CONSTRAINT "claim_resolutions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clause_status_updates" ADD CONSTRAINT "clause_status_updates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clauses" ADD CONSTRAINT "clauses_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "constructions" ADD CONSTRAINT "constructions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deduplication_results" ADD CONSTRAINT "deduplication_results_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "directions" ADD CONSTRAINT "directions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_equivalences" ADD CONSTRAINT "entity_equivalences_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fact_relationships" ADD CONSTRAINT "fact_relationships_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "formal_models" ADD CONSTRAINT "formal_models_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frame_sessions" ADD CONSTRAINT "frame_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_records" ADD CONSTRAINT "gate_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "limitations" ADD CONSTRAINT "limitations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obstructions" ADD CONSTRAINT "obstructions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ontology_axioms" ADD CONSTRAINT "ontology_axioms_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "problem_fragments" ADD CONSTRAINT "problem_fragments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_equivalences" ADD CONSTRAINT "property_equivalences_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposed_trials" ADD CONSTRAINT "proposed_trials_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reasoning_inferences" ADD CONSTRAINT "reasoning_inferences_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reductions" ADD CONSTRAINT "reductions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resumptions" ADD CONSTRAINT "resumptions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_patches" ADD CONSTRAINT "review_patches_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_corrections" ADD CONSTRAINT "status_corrections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "structural_scans" ADD CONSTRAINT "structural_scans_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studios" ADD CONSTRAINT "studios_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tooling_updates" ADD CONSTRAINT "tooling_updates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trials" ADD CONSTRAINT "trials_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watch_conditions" ADD CONSTRAINT "watch_conditions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "works" ADD CONSTRAINT "works_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agents_tenant_idx" ON "agents" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "archived_records_tenant_idx" ON "archived_records" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "attack_plans_tenant_idx" ON "attack_plans" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "canonical_triple_candidates_tenant_idx" ON "canonical_triple_candidates" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "citations_tenant_idx" ON "citations" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "claim_audit_log_tenant_idx" ON "claim_audit_log" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "claim_corrections_tenant_idx" ON "claim_corrections" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "claim_relationships_tenant_idx" ON "claim_relationships" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "claim_resolutions_tenant_idx" ON "claim_resolutions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "claims_tenant_idx" ON "claims" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "clause_status_updates_tenant_idx" ON "clause_status_updates" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "clauses_tenant_idx" ON "clauses" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "constructions_tenant_idx" ON "constructions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "deduplication_results_tenant_idx" ON "deduplication_results" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "directions_tenant_idx" ON "directions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "disputes_tenant_idx" ON "disputes" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "entity_equivalences_tenant_idx" ON "entity_equivalences" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "evidence_tenant_idx" ON "evidence" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "fact_relationships_tenant_idx" ON "fact_relationships" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "facts_tenant_idx" ON "facts" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "findings_tenant_idx" ON "findings" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "formal_models_tenant_idx" ON "formal_models" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "frame_sessions_tenant_idx" ON "frame_sessions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "gate_records_tenant_idx" ON "gate_records" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "limitations_tenant_idx" ON "limitations" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "observations_tenant_idx" ON "observations" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "obstructions_tenant_idx" ON "obstructions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "ontology_axioms_tenant_idx" ON "ontology_axioms" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "problem_fragments_tenant_idx" ON "problem_fragments" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "problems_tenant_idx" ON "problems" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "property_equivalences_tenant_idx" ON "property_equivalences" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "proposed_trials_tenant_idx" ON "proposed_trials" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "questions_tenant_idx" ON "questions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "quotations_tenant_idx" ON "quotations" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "reasoning_inferences_tenant_idx" ON "reasoning_inferences" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "reductions_tenant_idx" ON "reductions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "resumptions_tenant_idx" ON "resumptions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "review_patches_tenant_idx" ON "review_patches" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "sessions_tenant_idx" ON "sessions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "sources_tenant_idx" ON "sources" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "status_corrections_tenant_idx" ON "status_corrections" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "structural_scans_tenant_idx" ON "structural_scans" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "studios_tenant_idx" ON "studios" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "tooling_updates_tenant_idx" ON "tooling_updates" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "trials_tenant_idx" ON "trials" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "verifications_tenant_idx" ON "verifications" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "watch_conditions_tenant_idx" ON "watch_conditions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "works_tenant_idx" ON "works" USING btree ("tenant_id");