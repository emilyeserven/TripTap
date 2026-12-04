-- Fill the new trust columns from what each existing row already proves. Nothing is guessed: a row
-- that matches no rule keeps `authorship` NULL (unknown) and `sort_state` 'unsorted'.

-- Sentence-bank imports recorded their link only as a note ("From Tatoeba #123 (by x) · …",
-- "From Renshuu #7"). Lift it into the provider + id pair.
UPDATE "sentences"
SET "external_provider" = lower(substring("notes" from '^From (Tatoeba|Renshuu) #')),
    "external_id" = substring("notes" from '^From (?:Tatoeba|Renshuu) #(\w+)'),
    "authorship" = 'sentence_bank'
WHERE "notes" ~ '^From (Tatoeba|Renshuu) #\w+';
--> statement-breakpoint

-- What the learner wrote: mine-kind rows, and anything promoted from a writing or a tutor lesson.
UPDATE "sentences" SET "authorship" = 'me'
WHERE "authorship" IS NULL
  AND ("kind" = 'mine' OR "writing_id" IS NOT NULL OR "lesson_id" IS NOT NULL);
--> statement-breakpoint

-- Harvested from real material: tied to an Origin, a capture, or imported media.
UPDATE "sentences" SET "authorship" = 'published'
WHERE "authorship" IS NULL
  AND ("source_id" IS NOT NULL OR "capture_id" IS NOT NULL
       OR "audio_key" IS NOT NULL OR "image_key" IS NOT NULL);
--> statement-breakpoint

-- A derived row was written by whoever wrote its parent: a bank row promoted from My Sentences is
-- still the learner's, and a study card of a harvested sentence is still harvested. One hop is the
-- whole lineage the app creates.
UPDATE "sentences" AS child SET "authorship" = parent."authorship"
FROM "sentences" AS parent
WHERE child."derived_from_id" = parent."id"
  AND child."authorship" IS NULL
  AND child."kind" <> 'mine'
  AND parent."authorship" IS NOT NULL;
--> statement-breakpoint

-- Sorted: the learner's own sentences and chosen study cards are kept by definition, as is any bank
-- sentence they already acted on (promoted it from another sentence, made a study card from it,
-- marked it shadowable, or put it in a sentence list). Every other bank row stays unsorted.
UPDATE "sentences" SET "sort_state" = 'kept' WHERE "kind" IN ('mine', 'practice');
--> statement-breakpoint
UPDATE "sentences" AS s SET "sort_state" = 'kept'
WHERE s."kind" = 'bank'
  AND (s."shadowable" = true
       OR s."derived_from_id" IS NOT NULL
       OR EXISTS (SELECT 1 FROM "sentences" c WHERE c."derived_from_id" = s."id")
       OR EXISTS (SELECT 1 FROM "shadowing_lists" l WHERE l."sentence_ids" @> to_jsonb(s."id"::text)));
