CREATE TABLE "campaign_notes" (
	"id" text PRIMARY KEY NOT NULL,
	"campaign_id" text NOT NULL,
	"date" date,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"shared" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "start_date" date DEFAULT '2077-05-01' NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "today" date DEFAULT '2077-05-01' NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_notes" ADD CONSTRAINT "campaign_notes_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_notes_campaign_idx" ON "campaign_notes" USING btree ("campaign_id","date");