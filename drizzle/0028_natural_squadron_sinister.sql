CREATE TABLE "tenant_recovery_policies" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"rpo_minutes" integer,
	"rto_minutes" integer,
	"backup_expiry_window_days" integer,
	"restore_drill_interval_days" integer,
	"enforcement" text DEFAULT 'advisory' NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "tenant_recovery_policies_enforcement_allowed" CHECK ("tenant_recovery_policies"."enforcement" IN ('advisory', 'enforced'))
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "prefix" text NOT NULL;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "last_used_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tenant_recovery_policies" ADD CONSTRAINT "tenant_recovery_policies_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;