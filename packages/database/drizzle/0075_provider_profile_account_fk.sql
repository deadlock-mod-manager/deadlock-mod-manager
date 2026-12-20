SET LOCAL lock_timeout = '3s';--> statement-breakpoint
DELETE FROM "provider_profile" AS "profile" WHERE NOT EXISTS (SELECT 1 FROM "account" WHERE "account"."provider_id" = "profile"."provider_id" AND "account"."account_id" = "profile"."account_id");--> statement-breakpoint
ALTER TABLE "provider_profile" ADD CONSTRAINT "provider_profile_account_fk" FOREIGN KEY ("provider_id","account_id") REFERENCES "public"."account"("provider_id","account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_profile" DROP COLUMN "display_name";--> statement-breakpoint
ALTER TABLE "provider_profile" DROP COLUMN "avatar_url";