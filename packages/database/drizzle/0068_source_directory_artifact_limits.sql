ALTER TABLE "source_directory_artifact" ADD COLUMN "size_bytes" bigint;--> statement-breakpoint
ALTER TABLE "source_directory_artifact" ADD COLUMN "interrupted_checks" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "source_directory_artifact_unchecked_idx" ON "source_directory_artifact" USING btree ("updated_at") WHERE "source_directory_artifact"."checked_at" is null;