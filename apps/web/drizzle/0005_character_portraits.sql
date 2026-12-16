CREATE TABLE "character_portraits" (
	"id" text PRIMARY KEY NOT NULL,
	"character_id" text NOT NULL,
	"position" integer NOT NULL,
	"main" boolean DEFAULT false NOT NULL,
	"mime" text NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "character_portraits" ADD CONSTRAINT "character_portraits_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "character_portraits_character_idx" ON "character_portraits" USING btree ("character_id");