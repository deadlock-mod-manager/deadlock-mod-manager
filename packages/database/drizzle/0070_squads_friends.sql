CREATE TABLE "squad_friend_request" (
	"id" text PRIMARY KEY NOT NULL,
	"from_user_id" text NOT NULL,
	"to_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "squad_friendship" (
	"user_id" text NOT NULL,
	"friend_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "squad_friendship_user_id_friend_user_id_pk" PRIMARY KEY("user_id","friend_user_id")
);
--> statement-breakpoint
CREATE TABLE "squad_profile" (
	"user_id" text PRIMARY KEY NOT NULL,
	"display_name" text,
	"mains" jsonb,
	"main_priorities" jsonb,
	"shares_skins" boolean DEFAULT true NOT NULL,
	"discoverable" boolean DEFAULT false NOT NULL,
	"loadout" jsonb,
	"loadout_revision" integer DEFAULT 0 NOT NULL,
	"loadout_updated_at" timestamp,
	"last_seen_at" timestamp,
	"in_game_at" timestamp,
	"activity" jsonb,
	"co_players" jsonb,
	"co_players_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "squad_friend_request" ADD CONSTRAINT "squad_friend_request_from_user_id_user_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "squad_friend_request" ADD CONSTRAINT "squad_friend_request_to_user_id_user_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "squad_friendship" ADD CONSTRAINT "squad_friendship_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "squad_friendship" ADD CONSTRAINT "squad_friendship_friend_user_id_user_id_fk" FOREIGN KEY ("friend_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "squad_profile" ADD CONSTRAINT "squad_profile_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_squad_friend_request_pair" ON "squad_friend_request" USING btree ("from_user_id","to_user_id");--> statement-breakpoint
CREATE INDEX "idx_squad_friend_request_to" ON "squad_friend_request" USING btree ("to_user_id");