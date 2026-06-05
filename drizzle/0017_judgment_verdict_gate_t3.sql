ALTER TABLE "formal_models" ADD COLUMN "parameter_range" text;--> statement-breakpoint
ALTER TABLE "formal_models" ADD COLUMN "covers_parameter_range" boolean;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "parameter_range" text;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "parameter_range" text;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "covers_parameter_range" boolean;