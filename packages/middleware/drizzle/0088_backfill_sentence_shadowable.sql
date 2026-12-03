-- Carry the old two-state flag into the new three-state column: a sentence that was marked as a
-- shadowing candidate is shadowable; an unmarked one was never decided, so it stays NULL.
UPDATE "sentences" SET "shadowable" = true WHERE "shadowing_candidate" = true;
