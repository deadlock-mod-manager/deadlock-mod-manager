CREATE TABLE "mod_license" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"submission_type" text NOT NULL,
	"submission_id" text NOT NULL,
	"license" text NOT NULL,
	"checklist" jsonb NOT NULL,
	"text_hash" text NOT NULL,
	"verdict" text,
	"confidence" real,
	"classification" jsonb,
	"model_version" text,
	"classified_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "policy_rule" ADD COLUMN "restriction" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "mod_license_identity_idx" ON "mod_license" USING btree ("provider","submission_type","submission_id");