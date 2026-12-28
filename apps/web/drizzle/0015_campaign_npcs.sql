ALTER TABLE "campaign_characters" ADD COLUMN "shown" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "characters" ADD COLUMN "npc_stats" jsonb;