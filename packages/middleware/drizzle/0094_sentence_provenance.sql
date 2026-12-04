ALTER TABLE "sentences" ADD COLUMN "authorship" text;--> statement-breakpoint
ALTER TABLE "sentences" ADD COLUMN "text_level" text;--> statement-breakpoint
ALTER TABLE "sentences" ADD COLUMN "sort_state" text DEFAULT 'unsorted' NOT NULL;--> statement-breakpoint
ALTER TABLE "sentences" ADD COLUMN "external_provider" text;--> statement-breakpoint
ALTER TABLE "sentences" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "text_level" text;