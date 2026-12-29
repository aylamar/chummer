ALTER TABLE "campaign_notes" ADD COLUMN "end_date" date;--> statement-breakpoint
ALTER TABLE "campaign_notes" ADD COLUMN "time" text;--> statement-breakpoint
ALTER TABLE "campaign_notes" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "campaign_notes" ADD COLUMN "shared_with" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- What there is so far is the GM's.
UPDATE "campaign_notes" SET "owner_id" = "campaigns"."gm_id" FROM "campaigns" WHERE "campaigns"."id" = "campaign_notes"."campaign_id";--> statement-breakpoint
ALTER TABLE "campaign_notes" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_notes" ADD CONSTRAINT "campaign_notes_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
