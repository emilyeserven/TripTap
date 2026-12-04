CREATE TABLE "study_daily_snapshots" (
	"day" date PRIMARY KEY NOT NULL,
	"load_due" integer,
	"renshuu_due" integer,
	"today_vocab" integer,
	"total_vocab" integer,
	"xp" double precision DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
