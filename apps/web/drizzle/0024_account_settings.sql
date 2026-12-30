ALTER TABLE "user_settings" ADD COLUMN "theme" text;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "dice" text DEFAULT 'app' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "week_start" text DEFAULT 'sunday' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "start" text DEFAULT 'characters' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "visited" jsonb DEFAULT '{}'::jsonb NOT NULL;