CREATE TABLE "character_shares" (
	"id" text PRIMARY KEY NOT NULL,
	"character_id" text NOT NULL,
	"token" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "character_shares_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "character_shares" ADD CONSTRAINT "character_shares_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "character_shares" ADD CONSTRAINT "character_shares_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "character_shares_character_idx" ON "character_shares" USING btree ("character_id");