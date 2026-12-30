SET LOCAL lock_timeout = '3s';--> statement-breakpoint
LOCK TABLE "report" IN SHARE ROW EXCLUSIVE MODE;--> statement-breakpoint
-- Concurrent requests could store the same reporter twice; keep the oldest row.
DELETE FROM "report" WHERE "id" IN (
	SELECT "id" FROM (
		SELECT "id", row_number() OVER (
			PARTITION BY "provider", "submission_type", "submission_id", "reporter_hardware_id"
			ORDER BY "created_at" NULLS LAST, "id"
		) AS "position"
		FROM "report"
		WHERE "provider" IS NOT NULL
			AND "submission_type" IS NOT NULL
			AND "submission_id" IS NOT NULL
			AND "reporter_hardware_id" IS NOT NULL
	) AS "ranked"
	WHERE "position" > 1
);--> statement-breakpoint
CREATE UNIQUE INDEX "report_identity_reporter_hardware_id_idx" ON "report" USING btree ("provider","submission_type","submission_id","reporter_hardware_id") WHERE "report"."reporter_hardware_id" is not null;
