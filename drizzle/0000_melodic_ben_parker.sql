CREATE TYPE "public"."agent_status" AS ENUM('active', 'inactive', 'retired', 'suspended');--> statement-breakpoint
CREATE TYPE "public"."agent_type" AS ENUM('human', 'ai_model');--> statement-breakpoint
CREATE TYPE "public"."citation_kind" AS ENUM('extends', 'disagrees-with', 'agrees-with', 'confirms', 'refutes', 'uses-method-of', 'uses-data-of', 'obtains-background-from', 'obtains-support-from', 'uses-conclusions-from', 'qualifies', 'reviews', 'critiques', 'compiles', 'supports', 'cites-as-authority', 'cites-as-data-source', 'cites-as-evidence', 'cites-as-related', 'cites-for-information', 'replies-to', 'updates', 'retracts');--> statement-breakpoint
CREATE TYPE "public"."claim_kind" AS ENUM('descriptive', 'interpretive', 'normative', 'methodological', 'empirical', 'definitional', 'postulate', 'hypothesis');--> statement-breakpoint
CREATE TYPE "public"."claim_lifecycle_status" AS ENUM('asserted', 'assumed', 'proven', 'refuted', 'superseded');--> statement-breakpoint
CREATE TYPE "public"."confidence_level" AS ENUM('speculative', 'low', 'moderate', 'high', 'verified');--> statement-breakpoint
CREATE TYPE "public"."correction_kind" AS ENUM('correction', 'erratum', 'retraction', 'expression-of-concern', 'addendum');--> statement-breakpoint
CREATE TYPE "public"."dedup_match_type" AS ENUM('no_match', 'exact_hash');--> statement-breakpoint
CREATE TYPE "public"."dispute_outcome" AS ENUM('open', 'resolved', 'partially_resolved', 'inconclusive');--> statement-breakpoint
CREATE TYPE "public"."evidence_kind" AS ENUM('data', 'derivation', 'citation', 'observation', 'exemplar', 'textual-passage', 'thought-experiment', 'experiment', 'expert-opinion');--> statement-breakpoint
CREATE TYPE "public"."fact_relationship_type" AS ENUM('supports', 'contradicts', 'implies', 'depends_on', 'specializes', 'refines');--> statement-breakpoint
CREATE TYPE "public"."fact_truth_value" AS ENUM('true', 'false', 'unknown', 'partially_true');--> statement-breakpoint
CREATE TYPE "public"."finding_outcome" AS ENUM('supports', 'refutes', 'inconclusive', 'partial');--> statement-breakpoint
CREATE TYPE "public"."outbox_status" AS ENUM('pending', 'published', 'failed');--> statement-breakpoint
CREATE TYPE "public"."provenance_source_type" AS ENUM('primary_text', 'secondary_literature', 'archival_record', 'dataset', 'interview', 'observation', 'derivation', 'model_output', 'personal_communication', 'experimental_result', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."work_kind" AS ENUM('journal-article', 'book', 'book-chapter', 'thesis', 'report', 'preprint', 'conference-paper', 'newspaper-article', 'archival-document', 'film', 'audio-recording', 'website', 'dataset', 'software', 'other');--> statement-breakpoint
CREATE TABLE "agents" (
	"id" text PRIMARY KEY NOT NULL,
	"type" "agent_type" NOT NULL,
	"name" text NOT NULL,
	"status" "agent_status" DEFAULT 'active' NOT NULL,
	"email" text,
	"organization" text,
	"role" text,
	"expertise" text[],
	"credentials" jsonb,
	"model_provider" text,
	"model_version" text,
	"model_family" text,
	"system_prompt" text,
	"temperature" numeric(3, 2),
	"max_tokens" integer,
	"trust_score" numeric(3, 2),
	"total_assertions" integer DEFAULT 0,
	"confirmed_assertions" integer DEFAULT 0,
	"refuted_assertions" integer DEFAULT 0,
	"disputed_assertions" integer DEFAULT 0,
	"first_seen" timestamp with time zone NOT NULL,
	"last_seen" timestamp with time zone NOT NULL,
	"retired_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "agents_temperature_range" CHECK ("agents"."temperature" IS NULL OR ("agents"."temperature" >= 0 AND "agents"."temperature" <= 2)),
	CONSTRAINT "agents_trust_score_range" CHECK ("agents"."trust_score" IS NULL OR ("agents"."trust_score" >= 0 AND "agents"."trust_score" <= 1))
);
--> statement-breakpoint
CREATE TABLE "citations" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"citing_claim_id" text NOT NULL,
	"cited_work_id" text NOT NULL,
	"cited_quotation_id" text,
	"kind" "citation_kind" NOT NULL,
	"rationale" text,
	"citing_section" text,
	"citing_locator" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claim_audit_log" (
	"id" text PRIMARY KEY NOT NULL,
	"claim_id" text NOT NULL,
	"previous_state" "claim_lifecycle_status",
	"new_state" "claim_lifecycle_status" NOT NULL,
	"changed_by_agent_id" text NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	"reason" text,
	"metadata" jsonb
);
--> statement-breakpoint
CREATE TABLE "claim_corrections" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"original_claim_id" text NOT NULL,
	"kind" "correction_kind" NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"issued_date" timestamp with time zone,
	"notice_url" text,
	"reason" text,
	"issued_by_agent_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claim_resolutions" (
	"id" text PRIMARY KEY NOT NULL,
	"claim_id" text NOT NULL,
	"fact_id" text,
	"resolved_by_agent_id" text NOT NULL,
	"resolved_at" timestamp with time zone NOT NULL,
	"outcome" "claim_lifecycle_status" NOT NULL,
	"reasoning" text,
	"evidence_considered" jsonb,
	"confidence_level" "confidence_level",
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"statement" text NOT NULL,
	"formal_expression" text,
	"domain_context" text NOT NULL,
	"kind" "claim_kind" NOT NULL,
	"confidence_level" "confidence_level",
	"confidence_score" numeric(3, 2),
	"confidence_rationale" text,
	"provenance_source_type" "provenance_source_type",
	"provenance_source_label" text,
	"provenance_source_url" text,
	"provenance_retrieved_at" timestamp with time zone,
	"lifecycle_status" "claim_lifecycle_status" DEFAULT 'asserted' NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"superseded_by" text,
	"superseded_at" timestamp with time zone,
	"supersession_reason" text,
	"canonical_form" text,
	"canonical_hash_value" text,
	"deduplication_confidence" numeric(3, 2),
	"deduplicated_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "lifecycle_superseded_requires_replacement" CHECK ("claims"."lifecycle_status" <> 'superseded' OR "claims"."superseded_by" IS NOT NULL),
	CONSTRAINT "no_self_supersession" CHECK ("claims"."superseded_by" <> "claims"."id"),
	CONSTRAINT "at_least_one_confidence" CHECK ("claims"."confidence_level" IS NOT NULL OR "claims"."confidence_score" IS NOT NULL),
	CONSTRAINT "claims_confidence_score_range" CHECK ("claims"."confidence_score" IS NULL OR ("claims"."confidence_score" >= 0 AND "claims"."confidence_score" <= 1))
);
--> statement-breakpoint
CREATE TABLE "deduplication_results" (
	"id" text PRIMARY KEY NOT NULL,
	"source_table" text NOT NULL,
	"source_id" text NOT NULL,
	"target_id" text,
	"match_type" "dedup_match_type" NOT NULL,
	"confidence" numeric(3, 2) NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"checked_by_method" text NOT NULL,
	"shacl_violation" boolean DEFAULT false NOT NULL,
	"violation_message" text,
	"human_review_required" boolean DEFAULT false NOT NULL,
	"metadata" jsonb
);
--> statement-breakpoint
CREATE TABLE "disputes" (
	"id" text PRIMARY KEY NOT NULL,
	"claim_id_1" text NOT NULL,
	"claim_id_2" text NOT NULL,
	"description" text,
	"opened_by_agent_id" text NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"outcome" "dispute_outcome" DEFAULT 'open' NOT NULL,
	"outcome_reasoning" text,
	"resolved_at" timestamp with time zone,
	"resolved_by_agent_id" text,
	"preferred_claim_id" text,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "disputes_no_self_ref" CHECK ("disputes"."claim_id_1" <> "disputes"."claim_id_2")
);
--> statement-breakpoint
CREATE TABLE "events_outbox" (
	"id" text PRIMARY KEY NOT NULL,
	"event_name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"tenant_id" text,
	"status" "outbox_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone NOT NULL,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "evidence" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"claim_id" text NOT NULL,
	"work_id" text NOT NULL,
	"quotation_id" text,
	"locator" text,
	"supports" boolean NOT NULL,
	"relevance_score" numeric(3, 2),
	"kind" "evidence_kind" NOT NULL,
	"extracted_text" text,
	"added_by_agent_id" text NOT NULL,
	"added_at" timestamp with time zone NOT NULL,
	"note" text,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "evidence_relevance_range" CHECK ("evidence"."relevance_score" IS NULL OR ("evidence"."relevance_score" >= 0 AND "evidence"."relevance_score" <= 1)),
	CONSTRAINT "evidence_anchor_present" CHECK ("evidence"."quotation_id" IS NOT NULL OR "evidence"."locator" IS NOT NULL OR "evidence"."extracted_text" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "fact_relationships" (
	"id" text PRIMARY KEY NOT NULL,
	"fact_id_1" text NOT NULL,
	"fact_id_2" text NOT NULL,
	"relationship_type" "fact_relationship_type" NOT NULL,
	"description" text,
	"strength" numeric(3, 2),
	"created_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "fact_relationships_strength_range" CHECK ("fact_relationships"."strength" IS NULL OR ("fact_relationships"."strength" >= 0 AND "fact_relationships"."strength" <= 1)),
	CONSTRAINT "fact_relationships_no_self_ref" CHECK ("fact_relationships"."fact_id_1" <> "fact_relationships"."fact_id_2")
);
--> statement-breakpoint
CREATE TABLE "facts" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"claim_id" text,
	"statement" text NOT NULL,
	"formal_expression" text,
	"domain_context" text NOT NULL,
	"kind" "claim_kind" NOT NULL,
	"truth_value" "fact_truth_value" DEFAULT 'unknown' NOT NULL,
	"authority" text,
	"source_description" text,
	"canonical_form" text,
	"canonical_hash_value" text,
	"deduplication_confidence" numeric(3, 2),
	"deduplicated_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "findings" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"statement" text NOT NULL,
	"tests_hypothesis_id" text,
	"outcome" "finding_outcome",
	"supported_by_evidence" text[],
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "findings_outcome_requires_hypothesis" CHECK ("findings"."outcome" IS NULL OR "findings"."tests_hypothesis_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"tenant_id" text NOT NULL,
	"principal_scope" text NOT NULL,
	"key" text NOT NULL,
	"status" integer NOT NULL,
	"body" jsonb NOT NULL,
	"body_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "idempotency_keys_tenant_id_principal_scope_key_pk" PRIMARY KEY("tenant_id","principal_scope","key")
);
--> statement-breakpoint
CREATE TABLE "problem_fragments" (
	"id" text PRIMARY KEY NOT NULL,
	"problemId" text NOT NULL,
	"content" text NOT NULL,
	"ordering" integer NOT NULL,
	"createdAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "problems" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"domain" text NOT NULL,
	"target" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "questions" (
	"id" text PRIMARY KEY NOT NULL,
	"problemId" text NOT NULL,
	"question" text NOT NULL,
	"priority" text NOT NULL,
	"status" text NOT NULL,
	"suggestedApproach" text,
	"createdAt" timestamp with time zone NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL,
	"version" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotations" (
	"id" text PRIMARY KEY NOT NULL,
	"problem_id" text NOT NULL,
	"work_id" text NOT NULL,
	"locator" text NOT NULL,
	"body" text NOT NULL,
	"body_language" text NOT NULL,
	"emphasis" text,
	"omissions_present" boolean DEFAULT false NOT NULL,
	"translated_from" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "quotations_body_language_iso639" CHECK ("quotations"."body_language" ~ '^[a-z]{2}$'),
	CONSTRAINT "quotations_omissions_declared" CHECK ("quotations"."body" NOT ILIKE '%[...]%' OR "quotations"."omissions_present" = true),
	CONSTRAINT "quotations_no_self_translation" CHECK ("quotations"."translated_from" <> "quotations"."id")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"studioId" text NOT NULL,
	"fragmentId" text,
	"sessionFile" text NOT NULL,
	"finalAnswer" text,
	"expectedAnswer" text,
	"notes" text,
	"toolClasses" jsonb,
	"createdAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" text PRIMARY KEY NOT NULL,
	"problemId" text NOT NULL,
	"kind" text NOT NULL,
	"citation" text NOT NULL,
	"identifier" text,
	"reliability" text NOT NULL,
	"note" text,
	"createdAt" timestamp with time zone NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "studios" (
	"id" text PRIMARY KEY NOT NULL,
	"problemId" text NOT NULL,
	"name" text NOT NULL,
	"goal" text NOT NULL,
	"strategy" text,
	"defaultModel" text,
	"defaultBudget" integer,
	"status" text NOT NULL,
	"createdAt" timestamp with time zone NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL,
	"version" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" text PRIMARY KEY NOT NULL,
	"claim_id" text NOT NULL,
	"verified_by_agent_id" text NOT NULL,
	"verified_at" timestamp with time zone NOT NULL,
	"verification_method" text NOT NULL,
	"result" boolean NOT NULL,
	"confidence_from_verification" "confidence_level" NOT NULL,
	"reproducible" boolean,
	"reproducibility_notes" text,
	"notes" text,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"subscription_id" text NOT NULL,
	"status" text NOT NULL,
	"status_code" integer,
	"attempts" integer DEFAULT 1 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone NOT NULL,
	"delivered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "webhook_subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"secret" text NOT NULL,
	"events" text[] NOT NULL,
	"signature_scheme" text DEFAULT 'hmac_sha256' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "works" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" "work_kind" NOT NULL,
	"title" text NOT NULL,
	"authors_free_text" text[],
	"year" integer,
	"venue" text,
	"publisher" text,
	"doi" text,
	"isbn" text,
	"issn" text,
	"url" text,
	"language" text,
	"page_count" integer,
	"translation_of" text,
	"edition_of" text,
	"authority" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "works_year_range" CHECK ("works"."year" IS NULL OR ("works"."year" >= 0 AND "works"."year" <= 2100)),
	CONSTRAINT "works_language_iso639" CHECK ("works"."language" IS NULL OR "works"."language" ~ '^[a-z]{2}$'),
	CONSTRAINT "works_no_self_translation" CHECK ("works"."translation_of" <> "works"."id"),
	CONSTRAINT "works_no_self_edition" CHECK ("works"."edition_of" <> "works"."id")
);
--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_citing_claim_id_claims_id_fk" FOREIGN KEY ("citing_claim_id") REFERENCES "public"."claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_cited_work_id_works_id_fk" FOREIGN KEY ("cited_work_id") REFERENCES "public"."works"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_cited_quotation_id_quotations_id_fk" FOREIGN KEY ("cited_quotation_id") REFERENCES "public"."quotations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_audit_log" ADD CONSTRAINT "claim_audit_log_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_audit_log" ADD CONSTRAINT "claim_audit_log_changed_by_agent_id_agents_id_fk" FOREIGN KEY ("changed_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_corrections" ADD CONSTRAINT "claim_corrections_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_corrections" ADD CONSTRAINT "claim_corrections_original_claim_id_claims_id_fk" FOREIGN KEY ("original_claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_corrections" ADD CONSTRAINT "claim_corrections_issued_by_agent_id_agents_id_fk" FOREIGN KEY ("issued_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_resolutions" ADD CONSTRAINT "claim_resolutions_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_resolutions" ADD CONSTRAINT "claim_resolutions_fact_id_facts_id_fk" FOREIGN KEY ("fact_id") REFERENCES "public"."facts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_resolutions" ADD CONSTRAINT "claim_resolutions_resolved_by_agent_id_agents_id_fk" FOREIGN KEY ("resolved_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_superseded_by_claims_id_fk" FOREIGN KEY ("superseded_by") REFERENCES "public"."claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_claim_id_1_claims_id_fk" FOREIGN KEY ("claim_id_1") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_claim_id_2_claims_id_fk" FOREIGN KEY ("claim_id_2") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_opened_by_agent_id_agents_id_fk" FOREIGN KEY ("opened_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_resolved_by_agent_id_agents_id_fk" FOREIGN KEY ("resolved_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_preferred_claim_id_claims_id_fk" FOREIGN KEY ("preferred_claim_id") REFERENCES "public"."claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_quotation_id_quotations_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_added_by_agent_id_agents_id_fk" FOREIGN KEY ("added_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fact_relationships" ADD CONSTRAINT "fact_relationships_fact_id_1_facts_id_fk" FOREIGN KEY ("fact_id_1") REFERENCES "public"."facts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fact_relationships" ADD CONSTRAINT "fact_relationships_fact_id_2_facts_id_fk" FOREIGN KEY ("fact_id_2") REFERENCES "public"."facts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_tests_hypothesis_id_claims_id_fk" FOREIGN KEY ("tests_hypothesis_id") REFERENCES "public"."claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_translated_from_quotations_id_fk" FOREIGN KEY ("translated_from") REFERENCES "public"."quotations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_verified_by_agent_id_agents_id_fk" FOREIGN KEY ("verified_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_event_id_events_outbox_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events_outbox"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_subscription_id_webhook_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."webhook_subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "works" ADD CONSTRAINT "works_translation_of_works_id_fk" FOREIGN KEY ("translation_of") REFERENCES "public"."works"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "works" ADD CONSTRAINT "works_edition_of_works_id_fk" FOREIGN KEY ("edition_of") REFERENCES "public"."works"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agents_type_idx" ON "agents" USING btree ("type");--> statement-breakpoint
CREATE INDEX "agents_status_idx" ON "agents" USING btree ("status");--> statement-breakpoint
CREATE INDEX "citations_citing_claim_id_idx" ON "citations" USING btree ("citing_claim_id");--> statement-breakpoint
CREATE INDEX "citations_cited_work_id_idx" ON "citations" USING btree ("cited_work_id");--> statement-breakpoint
CREATE INDEX "citations_kind_idx" ON "citations" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "claim_audit_log_claim_id_idx" ON "claim_audit_log" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "claim_audit_log_changed_at_idx" ON "claim_audit_log" USING btree ("changed_at");--> statement-breakpoint
CREATE INDEX "claim_audit_log_changed_by_agent_id_idx" ON "claim_audit_log" USING btree ("changed_by_agent_id");--> statement-breakpoint
CREATE INDEX "claim_corrections_claim_id_idx" ON "claim_corrections" USING btree ("original_claim_id");--> statement-breakpoint
CREATE INDEX "claim_corrections_problem_id_idx" ON "claim_corrections" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "claim_resolutions_claim_id_idx" ON "claim_resolutions" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "claim_resolutions_fact_id_idx" ON "claim_resolutions" USING btree ("fact_id");--> statement-breakpoint
CREATE INDEX "claim_resolutions_outcome_idx" ON "claim_resolutions" USING btree ("outcome");--> statement-breakpoint
CREATE INDEX "claims_problem_id_idx" ON "claims" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "claims_agent_id_idx" ON "claims" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "claims_lifecycle_status_idx" ON "claims" USING btree ("lifecycle_status");--> statement-breakpoint
CREATE INDEX "claims_kind_idx" ON "claims" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "claims_superseded_by_idx" ON "claims" USING btree ("superseded_by");--> statement-breakpoint
CREATE UNIQUE INDEX "claims_problem_canonical_hash_uniq" ON "claims" USING btree ("problem_id","canonical_hash_value") WHERE "claims"."canonical_hash_value" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "dedup_results_source_idx" ON "deduplication_results" USING btree ("source_table","source_id");--> statement-breakpoint
CREATE INDEX "dedup_results_target_idx" ON "deduplication_results" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "dedup_results_match_type_idx" ON "deduplication_results" USING btree ("match_type");--> statement-breakpoint
CREATE INDEX "disputes_claim_id_1_idx" ON "disputes" USING btree ("claim_id_1");--> statement-breakpoint
CREATE INDEX "disputes_claim_id_2_idx" ON "disputes" USING btree ("claim_id_2");--> statement-breakpoint
CREATE INDEX "disputes_outcome_idx" ON "disputes" USING btree ("outcome");--> statement-breakpoint
CREATE INDEX "events_outbox_status_idx" ON "events_outbox" USING btree ("status");--> statement-breakpoint
CREATE INDEX "events_outbox_created_idx" ON "events_outbox" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "evidence_claim_id_idx" ON "evidence" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "evidence_work_id_idx" ON "evidence" USING btree ("work_id");--> statement-breakpoint
CREATE INDEX "evidence_kind_idx" ON "evidence" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "fact_relationships_fact_id_1_idx" ON "fact_relationships" USING btree ("fact_id_1");--> statement-breakpoint
CREATE INDEX "fact_relationships_fact_id_2_idx" ON "fact_relationships" USING btree ("fact_id_2");--> statement-breakpoint
CREATE INDEX "facts_problem_id_idx" ON "facts" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "facts_claim_id_idx" ON "facts" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "facts_truth_value_idx" ON "facts" USING btree ("truth_value");--> statement-breakpoint
CREATE UNIQUE INDEX "facts_problem_canonical_hash_uniq" ON "facts" USING btree ("problem_id","canonical_hash_value") WHERE "facts"."canonical_hash_value" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "findings_problem_id_idx" ON "findings" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "findings_tests_hypothesis_idx" ON "findings" USING btree ("tests_hypothesis_id");--> statement-breakpoint
CREATE INDEX "problem_fragments_problemId_idx" ON "problem_fragments" USING btree ("problemId");--> statement-breakpoint
CREATE INDEX "questions_problemId_idx" ON "questions" USING btree ("problemId");--> statement-breakpoint
CREATE INDEX "quotations_work_id_idx" ON "quotations" USING btree ("work_id");--> statement-breakpoint
CREATE INDEX "quotations_problem_id_idx" ON "quotations" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "sessions_studioId_idx" ON "sessions" USING btree ("studioId");--> statement-breakpoint
CREATE INDEX "sources_problemId_idx" ON "sources" USING btree ("problemId");--> statement-breakpoint
CREATE INDEX "studios_problemId_idx" ON "studios" USING btree ("problemId");--> statement-breakpoint
CREATE INDEX "verifications_claim_id_idx" ON "verifications" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "verifications_verified_by_agent_id_idx" ON "verifications" USING btree ("verified_by_agent_id");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_event_idx" ON "webhook_deliveries" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_subscription_idx" ON "webhook_deliveries" USING btree ("subscription_id");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_subscriptions_name_uq" ON "webhook_subscriptions" USING btree ("name");--> statement-breakpoint
CREATE INDEX "webhook_subscriptions_active_idx" ON "webhook_subscriptions" USING btree ("active");--> statement-breakpoint
CREATE UNIQUE INDEX "works_doi_uq" ON "works" USING btree ("doi");--> statement-breakpoint
CREATE UNIQUE INDEX "works_isbn_uq" ON "works" USING btree ("isbn");--> statement-breakpoint
CREATE INDEX "works_kind_idx" ON "works" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "works_year_idx" ON "works" USING btree ("year");