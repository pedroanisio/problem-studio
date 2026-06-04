CREATE TABLE "claims" (
	"id" text PRIMARY KEY NOT NULL,
	"problemId" text NOT NULL,
	"statement" text NOT NULL,
	"formalExpression" text,
	"domainContext" text NOT NULL,
	"kind" text NOT NULL,
	"confidence" text NOT NULL,
	"lifecycleState" text NOT NULL,
	"supersededById" text,
	"verifications" jsonb,
	"createdAt" timestamp with time zone NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL,
	"version" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "facts" (
	"id" text PRIMARY KEY NOT NULL,
	"problemId" text NOT NULL,
	"kind" text NOT NULL,
	"statement" text NOT NULL,
	"formalExpression" text,
	"domainContext" text NOT NULL,
	"sourceDescription" text,
	"createdAt" timestamp with time zone NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL,
	"version" integer NOT NULL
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
	"createdAt" timestamp with time zone NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL,
	"version" integer NOT NULL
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
CREATE INDEX "claims_problemId_idx" ON "claims" USING btree ("problemId");--> statement-breakpoint
CREATE INDEX "facts_problemId_idx" ON "facts" USING btree ("problemId");--> statement-breakpoint
CREATE INDEX "problem_fragments_problemId_idx" ON "problem_fragments" USING btree ("problemId");--> statement-breakpoint
CREATE INDEX "questions_problemId_idx" ON "questions" USING btree ("problemId");--> statement-breakpoint
CREATE INDEX "sessions_studioId_idx" ON "sessions" USING btree ("studioId");--> statement-breakpoint
CREATE INDEX "sources_problemId_idx" ON "sources" USING btree ("problemId");--> statement-breakpoint
CREATE INDEX "studios_problemId_idx" ON "studios" USING btree ("problemId");