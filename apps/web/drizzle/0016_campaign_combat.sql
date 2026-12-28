CREATE TABLE "campaign_combats" (
	"id" text PRIMARY KEY NOT NULL,
	"campaign_id" text NOT NULL,
	"turn" integer DEFAULT 1 NOT NULL,
	"pass" integer DEFAULT 0 NOT NULL,
	"acting" text,
	"undo" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_combats_campaign_id_unique" UNIQUE("campaign_id")
);
--> statement-breakpoint
CREATE TABLE "campaign_fighters" (
	"id" text PRIMARY KEY NOT NULL,
	"combat_id" text NOT NULL,
	"character_id" text,
	"name" text,
	"value" integer DEFAULT 0 NOT NULL,
	"dice" integer DEFAULT 1 NOT NULL,
	"mode" text DEFAULT 'physical' NOT NULL,
	"score" integer,
	"base" integer DEFAULT 0 NOT NULL,
	"acted" boolean DEFAULT false NOT NULL,
	"seized" boolean DEFAULT false NOT NULL,
	"toss" integer NOT NULL,
	CONSTRAINT "campaign_fighters_character_id_unique" UNIQUE("character_id")
);
--> statement-breakpoint
ALTER TABLE "campaign_combats" ADD CONSTRAINT "campaign_combats_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_fighters" ADD CONSTRAINT "campaign_fighters_combat_id_campaign_combats_id_fk" FOREIGN KEY ("combat_id") REFERENCES "public"."campaign_combats"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_fighters" ADD CONSTRAINT "campaign_fighters_character_id_campaign_characters_character_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."campaign_characters"("character_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_fighters_combat_idx" ON "campaign_fighters" USING btree ("combat_id");