CREATE TABLE "tenant_model_configs" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"service" text NOT NULL,
	"endpoint_url" text NOT NULL,
	"api_key_env_var" text,
	"auth_header_name" text DEFAULT 'authorization' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "tenant_model_configs_service_allowed" CHECK ("tenant_model_configs"."service" IN ('canonical_extractor', 'owl_reasoner')),
	CONSTRAINT "tenant_model_configs_auth_header_allowed" CHECK ("tenant_model_configs"."auth_header_name" <> '')
);
--> statement-breakpoint
ALTER TABLE "tenant_model_configs" ADD CONSTRAINT "tenant_model_configs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tenant_model_configs_tenant_idx" ON "tenant_model_configs" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "tenant_model_configs_service_idx" ON "tenant_model_configs" USING btree ("service");--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_model_configs_tenant_service_uq" ON "tenant_model_configs" USING btree ("tenant_id","service");
