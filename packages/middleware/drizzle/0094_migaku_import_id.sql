ALTER TABLE "sentences" ADD COLUMN "migaku_import_id" uuid;--> statement-breakpoint
ALTER TABLE "vocab" ADD COLUMN "migaku_import_id" uuid;--> statement-breakpoint
ALTER TABLE "sentences" ADD CONSTRAINT "sentences_migaku_import_id_migaku_imports_id_fk" FOREIGN KEY ("migaku_import_id") REFERENCES "public"."migaku_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vocab" ADD CONSTRAINT "vocab_migaku_import_id_migaku_imports_id_fk" FOREIGN KEY ("migaku_import_id") REFERENCES "public"."migaku_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Backfill: stamp legacy imported rows with their import, but only where that is provable. A committed
-- import claims the null-import rows tagged `deck:<its deck name>` and created at or after it when
-- (a) no other import record uses the same deck name, and (b) the matching rows add up exactly to
-- the sentences/vocab the import reported creating. Anything ambiguous stays null: "Delete cards"
-- then leaves it in place and reports it as a kept legacy row rather than guessing.
WITH imports AS (
  SELECT mi.id, mi.created_at, mi.sentences_created, mi.vocab_created,
    'deck:' || btrim(replace(mi.deck_name, ',', ' ')) AS tag
  FROM migaku_imports mi
  WHERE mi.status = 'committed' AND mi.deck_name IS NOT NULL
    AND (SELECT count(*) FROM migaku_imports o
      WHERE btrim(replace(o.deck_name, ',', ' ')) = btrim(replace(mi.deck_name, ',', ' '))) = 1
),
s_match AS (
  SELECT i.id AS import_id, s.id AS row_id
  FROM imports i JOIN sentences s ON s.migaku_import_id IS NULL AND s.created_at >= i.created_at
    AND EXISTS (SELECT 1 FROM unnest(string_to_array(s.tags, ',')) AS t(tag) WHERE btrim(t.tag) = i.tag)
),
v_match AS (
  SELECT i.id AS import_id, v.id AS row_id
  FROM imports i JOIN vocab v ON v.migaku_import_id IS NULL AND v.created_at >= i.created_at
    AND EXISTS (SELECT 1 FROM unnest(string_to_array(v.tags, ',')) AS t(tag) WHERE btrim(t.tag) = i.tag)
),
provable AS (
  SELECT i.id FROM imports i
  WHERE (SELECT count(*) FROM s_match m WHERE m.import_id = i.id) = coalesce(i.sentences_created, 0)
    AND (SELECT count(*) FROM v_match m WHERE m.import_id = i.id) = coalesce(i.vocab_created, 0)
)
UPDATE sentences SET migaku_import_id = m.import_id
FROM s_match m JOIN provable p ON p.id = m.import_id
WHERE sentences.id = m.row_id;
--> statement-breakpoint
WITH imports AS (
  SELECT mi.id, mi.created_at, mi.sentences_created, mi.vocab_created,
    'deck:' || btrim(replace(mi.deck_name, ',', ' ')) AS tag
  FROM migaku_imports mi
  WHERE mi.status = 'committed' AND mi.deck_name IS NOT NULL
    AND (SELECT count(*) FROM migaku_imports o
      WHERE btrim(replace(o.deck_name, ',', ' ')) = btrim(replace(mi.deck_name, ',', ' '))) = 1
),
-- Sentences already stamped by the statement above count as matched, so the totals still line up.
s_match AS (
  SELECT i.id AS import_id, s.id AS row_id
  FROM imports i JOIN sentences s ON (s.migaku_import_id IS NULL OR s.migaku_import_id = i.id)
    AND s.created_at >= i.created_at
    AND EXISTS (SELECT 1 FROM unnest(string_to_array(s.tags, ',')) AS t(tag) WHERE btrim(t.tag) = i.tag)
),
v_match AS (
  SELECT i.id AS import_id, v.id AS row_id
  FROM imports i JOIN vocab v ON v.migaku_import_id IS NULL AND v.created_at >= i.created_at
    AND EXISTS (SELECT 1 FROM unnest(string_to_array(v.tags, ',')) AS t(tag) WHERE btrim(t.tag) = i.tag)
),
provable AS (
  SELECT i.id FROM imports i
  WHERE (SELECT count(*) FROM s_match m WHERE m.import_id = i.id) = coalesce(i.sentences_created, 0)
    AND (SELECT count(*) FROM v_match m WHERE m.import_id = i.id) = coalesce(i.vocab_created, 0)
)
UPDATE vocab SET migaku_import_id = m.import_id
FROM v_match m JOIN provable p ON p.id = m.import_id
WHERE vocab.id = m.row_id;
