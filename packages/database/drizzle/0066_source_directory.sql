CREATE TABLE "source_directory_artifact" (
	"id" text PRIMARY KEY NOT NULL,
	"entry_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"artifact_id" text NOT NULL,
	"sha256" text NOT NULL,
	"url" text NOT NULL,
	"download_kind" text NOT NULL,
	"filename" text NOT NULL,
	"checked_at" timestamp,
	"check_error" text,
	"matched_submission_type" text,
	"matched_submission_id" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "source_directory_block" (
	"id" text PRIMARY KEY NOT NULL,
	"origin" text NOT NULL,
	"source_id" text NOT NULL,
	"reason" text,
	"created_by" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "source_directory_entry" (
	"id" text PRIMARY KEY NOT NULL,
	"descriptor_url" text NOT NULL,
	"origin" text NOT NULL,
	"source_id" text,
	"name" text,
	"description" text,
	"icon_url" text,
	"homepage_url" text,
	"state" text DEFAULT 'pending' NOT NULL,
	"review_state" text DEFAULT 'unreviewed' NOT NULL,
	"hidden_reason" text,
	"removal_reason" text,
	"submitted_via" text NOT NULL,
	"mod_count" integer DEFAULT 0 NOT NULL,
	"content_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"preview_image_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"snapshot_id" text,
	"last_catalog_change_at" timestamp,
	"last_checked_at" timestamp,
	"last_success_at" timestamp,
	"failing_since" timestamp,
	"last_error" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "source_directory_event" (
	"id" text PRIMARY KEY NOT NULL,
	"entry_id" text NOT NULL,
	"kind" text NOT NULL,
	"detail" text,
	"discord_message_id" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "source_directory_report" (
	"id" text PRIMARY KEY NOT NULL,
	"entry_id" text NOT NULL,
	"install_id" text NOT NULL,
	"reason" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "source_directory_suggestion" (
	"id" text PRIMARY KEY NOT NULL,
	"entry_id" text NOT NULL,
	"install_id" text NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "source_directory_artifact" ADD CONSTRAINT "source_directory_artifact_entry_id_source_directory_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."source_directory_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_directory_event" ADD CONSTRAINT "source_directory_event_entry_id_source_directory_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."source_directory_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_directory_report" ADD CONSTRAINT "source_directory_report_entry_id_source_directory_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."source_directory_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_directory_suggestion" ADD CONSTRAINT "source_directory_suggestion_entry_id_source_directory_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."source_directory_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "source_directory_artifact_entry_sha256_uk" ON "source_directory_artifact" USING btree ("entry_id","sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "source_directory_block_identity_uk" ON "source_directory_block" USING btree ("origin","source_id");--> statement-breakpoint
CREATE UNIQUE INDEX "source_directory_entry_descriptor_url_uk" ON "source_directory_entry" USING btree ("descriptor_url");--> statement-breakpoint
CREATE INDEX "source_directory_entry_identity_idx" ON "source_directory_entry" USING btree ("origin","source_id");--> statement-breakpoint
CREATE INDEX "source_directory_entry_state_idx" ON "source_directory_entry" USING btree ("state");--> statement-breakpoint
CREATE INDEX "source_directory_event_unannounced_idx" ON "source_directory_event" USING btree ("discord_message_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "source_directory_report_entry_install_uk" ON "source_directory_report" USING btree ("entry_id","install_id");--> statement-breakpoint
CREATE UNIQUE INDEX "source_directory_suggestion_entry_install_uk" ON "source_directory_suggestion" USING btree ("entry_id","install_id");