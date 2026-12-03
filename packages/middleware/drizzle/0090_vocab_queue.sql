CREATE TABLE "vocab_blocklist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"term" text NOT NULL,
	"reading" text DEFAULT '' NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vocab" ADD COLUMN "queue_state" text DEFAULT 'queued' NOT NULL;--> statement-breakpoint
ALTER TABLE "vocab" ADD COLUMN "renshuu_status" text DEFAULT 'unchecked' NOT NULL;--> statement-breakpoint
ALTER TABLE "vocab" ADD COLUMN "renshuu_word_id" text;--> statement-breakpoint
ALTER TABLE "vocab" ADD COLUMN "renshuu_checked_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "vocab_blocklist_term_reading_unique" ON "vocab_blocklist" USING btree ("term","reading");