CREATE TABLE "grammar_points" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"nuance" text,
	"summary" text,
	"constructions" jsonb,
	"relations" jsonb,
	"resources" jsonb,
	"examples" jsonb,
	"easy_examples" jsonb,
	"starred" boolean DEFAULT false NOT NULL,
	"tag_id" text,
	"tag_name" text,
	"renshuu_grammar_id" text,
	"origin" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"merged_into_id" uuid,
	"ai_lesson_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "grammar_points" ADD CONSTRAINT "grammar_points_merged_into_id_grammar_points_id_fk" FOREIGN KEY ("merged_into_id") REFERENCES "public"."grammar_points"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "grammar_points_tag_id_idx" ON "grammar_points" USING btree ("tag_id");--> statement-breakpoint
CREATE INDEX "grammar_points_status_idx" ON "grammar_points" USING btree ("status");