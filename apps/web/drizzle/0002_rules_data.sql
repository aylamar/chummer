CREATE TABLE "compiled_rulesets" (
	"hash" text PRIMARY KEY NOT NULL,
	"bundle_gz" "bytea" NOT NULL,
	"bundle_bytes" integer NOT NULL,
	"report" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "data_packs" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"manifest_guid" text,
	"version" text,
	"description" text,
	"authors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"hash" text NOT NULL,
	"file_count" integer NOT NULL,
	"path" text NOT NULL,
	"uploaded_by" text,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rulesets" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"base_pack_id" text NOT NULL,
	"custom_pack_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled_books" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"default_build_method" text DEFAULT 'Priority' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"compiled_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "data_packs" ADD CONSTRAINT "data_packs_uploaded_by_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rulesets" ADD CONSTRAINT "rulesets_base_pack_id_data_packs_id_fk" FOREIGN KEY ("base_pack_id") REFERENCES "public"."data_packs"("id") ON DELETE restrict ON UPDATE no action;