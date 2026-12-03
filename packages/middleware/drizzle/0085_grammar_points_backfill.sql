-- Fill the master grammar type from both existing stores. Ids are reused, so nothing that pointed
-- at a grammar note or an AI-lesson pattern needs remapping. Safe to re-run: existing ids are skipped.

-- The learner's own notes are the curated set: they arrive settled.
INSERT INTO "grammar_points" (
	"id", "title", "nuance", "summary", "constructions", "relations", "resources",
	"starred", "tag_id", "tag_name", "origin", "status", "created_at", "updated_at"
)
SELECT
	n."id", n."title", n."nuance", n."summary", n."constructions", n."relations", n."resources",
	n."starred", n."tag_id", n."tag_name", 'note', 'settled', n."created_at", n."updated_at"
FROM "grammar_notes" n
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint

-- AI-lesson patterns arrive as new, awaiting the condensing pass. pattern → title, gloss → nuance,
-- note → summary; the first Grammar Source tag (if the pattern was tagged) carries over.
INSERT INTO "grammar_points" (
	"id", "title", "nuance", "summary", "examples", "easy_examples",
	"tag_id", "tag_name", "origin", "status", "ai_lesson_id", "created_at", "updated_at"
)
SELECT
	g."id", g."pat", g."gloss", g."note", g."examples", g."easy_examples",
	g."grammar_terms"->0->>'id', g."grammar_terms"->0->>'name',
	'ai_lesson', 'new', g."ai_lesson_id", l."created_at", l."created_at"
FROM "ai_lesson_grammar" g
JOIN "ai_lessons" l ON l."id" = g."ai_lesson_id"
ON CONFLICT ("id") DO NOTHING;
