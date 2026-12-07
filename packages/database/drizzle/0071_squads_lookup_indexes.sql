-- As in 0064: plain CREATE INDEX blocks account writes (sign-ins, account links)
-- while it builds, and the migrator runs in a transaction, so it can't build
-- CONCURRENTLY. In production, create the account index CONCURRENTLY by hand
-- first; this statement then skips it.
CREATE INDEX IF NOT EXISTS "idx_account_user_provider" ON "account" USING btree ("user_id","provider_id");--> statement-breakpoint
CREATE INDEX "idx_squad_friendship_friend" ON "squad_friendship" USING btree ("friend_user_id");