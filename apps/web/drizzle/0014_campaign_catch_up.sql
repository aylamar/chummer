CREATE TABLE "campaign_bookings" (
	"character_id" text NOT NULL,
	"version" integer NOT NULL,
	"restored" integer,
	"pay" jsonb NOT NULL,
	"training" jsonb NOT NULL,
	"awards" jsonb NOT NULL,
	CONSTRAINT "campaign_bookings_character_id_version_pk" PRIMARY KEY("character_id","version")
);
--> statement-breakpoint
DROP TABLE "campaign_time_steps" CASCADE;--> statement-breakpoint
ALTER TABLE "campaign_characters" ADD COLUMN "awards" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_bookings" ADD CONSTRAINT "campaign_bookings_character_id_campaign_characters_character_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."campaign_characters"("character_id") ON DELETE cascade ON UPDATE no action;