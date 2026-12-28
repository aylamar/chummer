ALTER TABLE "campaign_combats" ADD COLUMN "seen" jsonb;--> statement-breakpoint
ALTER TABLE "campaign_fighters" ADD COLUMN "shown" boolean DEFAULT false NOT NULL;