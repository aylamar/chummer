CREATE TABLE "record_descriptions" (
	"file" text NOT NULL,
	"record_id" text NOT NULL,
	"name" text NOT NULL,
	"text" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "record_descriptions_file_record_id_pk" PRIMARY KEY("file","record_id")
);
--> statement-breakpoint
ALTER TABLE "record_descriptions" ADD CONSTRAINT "record_descriptions_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;