CREATE TABLE "provider_profile" (
	"provider_id" text NOT NULL,
	"account_id" text NOT NULL,
	"username" text,
	"display_name" text,
	"avatar_url" text,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "provider_profile_provider_id_account_id_pk" PRIMARY KEY("provider_id","account_id")
);
--> statement-breakpoint
ALTER TABLE "squad_profile" ADD COLUMN "searchable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_provider_profile_username" ON "provider_profile" USING btree ("provider_id","username");--> statement-breakpoint
CREATE INDEX "idx_squad_profile_searchable_name" ON "squad_profile" USING btree (lower("display_name") text_pattern_ops) WHERE "squad_profile"."searchable";