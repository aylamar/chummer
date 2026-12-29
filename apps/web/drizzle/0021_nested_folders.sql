ALTER TABLE "note_folders" ADD COLUMN "parent_id" text;--> statement-breakpoint
ALTER TABLE "note_folders" ADD CONSTRAINT "note_folders_parent_id_note_folders_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."note_folders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_folders_parent_idx" ON "note_folders" USING btree ("parent_id");