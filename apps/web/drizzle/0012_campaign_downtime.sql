ALTER TABLE "campaign_characters" ADD COLUMN "settled" date;--> statement-breakpoint
ALTER TABLE "campaign_characters" ADD COLUMN "owed_pay" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_characters" ADD COLUMN "lifestyles" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_characters" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "pay" jsonb;