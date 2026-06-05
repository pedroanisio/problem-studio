CREATE TABLE "tenant_deletion_certificates" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"tenant_name" text NOT NULL,
	"requested_by" text,
	"status" text DEFAULT 'completed' NOT NULL,
	"deleted_at" timestamp with time zone NOT NULL,
	"backup_expires_at" timestamp with time zone NOT NULL,
	"backup_expiry_window_days" integer DEFAULT 30 NOT NULL,
	"verification_summary" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "tenant_deletion_certificates_status_allowed" CHECK ("tenant_deletion_certificates"."status" IN ('completed')),
	CONSTRAINT "tenant_deletion_certificates_backup_window_positive" CHECK ("tenant_deletion_certificates"."backup_expiry_window_days" >= 0)
);
--> statement-breakpoint
CREATE INDEX "tenant_deletion_certificates_tenant_idx" ON "tenant_deletion_certificates" USING btree ("tenant_id");
--> statement-breakpoint
CREATE INDEX "tenant_deletion_certificates_deleted_at_idx" ON "tenant_deletion_certificates" USING btree ("deleted_at");
--> statement-breakpoint
CREATE INDEX "tenant_deletion_certificates_backup_expires_at_idx" ON "tenant_deletion_certificates" USING btree ("backup_expires_at");
