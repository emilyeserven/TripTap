CREATE TABLE "study_api_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"query" text,
	"request_body" jsonb,
	"response_body" jsonb,
	"status_code" integer NOT NULL,
	"duration_ms" integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX "study_api_log_created_at_idx" ON "study_api_log" USING btree ("created_at");