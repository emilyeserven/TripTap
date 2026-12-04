CREATE TABLE "renshuu_words" (
	"word_id" text PRIMARY KEY NOT NULL,
	"kanji" text,
	"kana" text,
	"mastery_perc" integer,
	"schedule_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "study_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sentence_source" text NOT NULL,
	"sentence_ref" text,
	"sentence_text" text NOT NULL,
	"difficulty" text NOT NULL,
	"target" jsonb,
	"grammar_point_id" uuid,
	"units" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "study_feedback" ADD CONSTRAINT "study_feedback_grammar_point_id_grammar_points_id_fk" FOREIGN KEY ("grammar_point_id") REFERENCES "public"."grammar_points"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "study_feedback_created_at_idx" ON "study_feedback" USING btree ("created_at");