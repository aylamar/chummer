CREATE TABLE "note_folders" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"character_id" text,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "note_folders_character_id_unique" UNIQUE("character_id")
);
--> statement-breakpoint
CREATE TABLE "note_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"note_id" text NOT NULL,
	"actor_id" text,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"version" integer NOT NULL,
	"open" boolean DEFAULT true NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"folder_id" text,
	"character_id" text,
	"chummer" text,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "note_folders" ADD CONSTRAINT "note_folders_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_folders" ADD CONSTRAINT "note_folders_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_versions" ADD CONSTRAINT "note_versions_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_versions" ADD CONSTRAINT "note_versions_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_folder_id_note_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."note_folders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_folders_owner_idx" ON "note_folders" USING btree ("owner_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "note_versions_note_idx" ON "note_versions" USING btree ("note_id","version");--> statement-breakpoint
CREATE INDEX "notes_owner_idx" ON "notes" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "notes_folder_idx" ON "notes" USING btree ("folder_id");--> statement-breakpoint
CREATE INDEX "notes_deleted_idx" ON "notes" USING btree ("deleted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notes_chummer_idx" ON "notes" USING btree ("character_id","chummer");--> statement-breakpoint
INSERT INTO "note_folders" ("id", "owner_id", "name", "character_id", "position")
SELECT gen_random_uuid()::text, c."owner_id", c."name", c."id",
	(row_number() OVER (PARTITION BY c."owner_id" ORDER BY c."updated_at" DESC, c."id"))::integer
FROM "characters" c
WHERE trim(coalesce(c."doc"->'identity'->>'notes', '') || coalesce(c."doc"->'identity'->>'gameNotes', '')) <> ''
	OR NOT EXISTS (SELECT 1 FROM "campaign_characters" m WHERE m."character_id" = c."id" AND m."status" = 'npc');--> statement-breakpoint
INSERT INTO "notes" ("id", "owner_id", "folder_id", "character_id", "chummer", "title", "body", "position")
SELECT gen_random_uuid()::text, f."owner_id", f."id", f."character_id", k."field", k."title",
	coalesce(c."doc"->'identity'->>k."field", ''), k."position"
FROM "note_folders" f
JOIN "characters" c ON c."id" = f."character_id"
CROSS JOIN (VALUES ('notes', 'Notes', 1), ('gameNotes', 'Game Notes', 2)) AS k("field", "title", "position");--> statement-breakpoint
UPDATE "characters"
SET "doc" = "doc" || jsonb_build_object('identity', ("doc"->'identity') || '{"notes": "", "gameNotes": ""}'::jsonb)
WHERE coalesce("doc"->'identity'->>'notes', '') <> '' OR coalesce("doc"->'identity'->>'gameNotes', '') <> '';
