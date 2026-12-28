CREATE TABLE "campaign_time_steps" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "campaign_time_steps_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"campaign_id" text NOT NULL,
	"character_id" text NOT NULL,
	"character_version" integer NOT NULL,
	"from_day" date NOT NULL,
	"to_day" date NOT NULL,
	"left_out" boolean NOT NULL,
	"training" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaign_characters" ADD COLUMN "training" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_characters" ADD COLUMN "busy" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "training" text DEFAULT 'one' NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_time_steps" ADD CONSTRAINT "campaign_time_steps_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_time_steps" ADD CONSTRAINT "campaign_time_steps_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_time_steps_character_idx" ON "campaign_time_steps" USING btree ("character_id","id");