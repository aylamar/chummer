ALTER TABLE "campaign_characters" ADD COLUMN "raised" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
UPDATE "campaign_characters"
SET "revision" = "revision" + 1, "training" = (
	SELECT jsonb_agg(CASE WHEN t @> '{"command": {"type": "improveAttribute", "abbrev": "EDG"}}'
		THEN t || jsonb_build_object('days', t->'done') ELSE t END ORDER BY n)
	FROM jsonb_array_elements("training") WITH ORDINALITY AS x(t, n)
)
WHERE "training" @> '[{"command": {"type": "improveAttribute", "abbrev": "EDG"}}]';