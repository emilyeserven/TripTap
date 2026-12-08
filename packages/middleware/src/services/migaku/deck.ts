/**
 * Deck helpers for Migaku imports: deriving a deck name from a filename, and bulk-deleting the bank
 * rows one import created. Rows are matched by their `migaku_import_id`, never by the `deck:<name>`
 * tag alone, because two imports can share a deck name. Deletion goes through the per-row services so
 * Garage media is cleaned up too.
 */

import type { DeleteDeckCardsResult } from "@sentence-bank/types";

import { hasDeckTag } from "@sentence-bank/types";
import { eq, isNull, or } from "drizzle-orm";

import { db } from "@/db";
import { sentences, vocab } from "@/db/schema";
import { deleteSentence } from "@/services/sentences";
import { deleteVocab } from "@/services/vocab";

/** Deck name from an uploaded filename: the basename without the `.apkg`/`.zip` extension. */
export function deckNameFromFilename(filename: string): string {
  const base = filename.replace(/\.(apkg|zip)$/i, "").trim();
  return base || "Imported deck";
}

/** The fields needed to decide whether a bank row belongs to an import. */
export interface ImportedRowRef {
  id: string;
  tags: string | null;
  migakuImportId: string | null;
}

/** Which rows an import's "Delete cards" removes, and which deck-tagged legacy rows it leaves alone. */
export interface DeckDeletionPlan {
  deleteIds: string[];
  legacyKeptIds: string[];
}

/**
 * Pure: pick the rows to delete for an import. Only rows stamped with `importId` are deleted; another
 * import's rows are never touched even when they share the deck tag. Rows with the deck tag and no
 * import id are legacy rows nobody can prove came from this import, so they are kept and reported.
 */
export function planDeckDeletion(
  rows: ImportedRowRef[],
  importId: string,
  deckName: string,
): DeckDeletionPlan {
  const deleteIds: string[] = [];
  const legacyKeptIds: string[] = [];
  for (const row of rows) {
    if (row.migakuImportId === importId) deleteIds.push(row.id);
    else if (row.migakuImportId === null && hasDeckTag(row.tags, deckName))
      legacyKeptIds.push(row.id);
  }
  return {
    deleteIds,
    legacyKeptIds,
  };
}

/**
 * Delete the sentences/vocab this import created. Deletes one row at a time via `deleteSentence`/
 * `deleteVocab` so each row's Garage media is removed too. Returns how many of each were deleted and
 * how many deck-tagged legacy rows were left in place.
 */
export async function deleteImportCards(
  importId: string,
  deckName: string,
): Promise<DeleteDeckCardsResult> {
  const [sentenceRows, vocabRows] = await Promise.all([
    db
      .select({
        id: sentences.id,
        tags: sentences.tags,
        migakuImportId: sentences.migakuImportId,
      })
      .from(sentences)
      .where(or(eq(sentences.migakuImportId, importId), isNull(sentences.migakuImportId))),
    db
      .select({
        id: vocab.id,
        tags: vocab.tags,
        migakuImportId: vocab.migakuImportId,
      })
      .from(vocab)
      .where(or(eq(vocab.migakuImportId, importId), isNull(vocab.migakuImportId))),
  ]);
  const sentencePlan = planDeckDeletion(sentenceRows, importId, deckName);
  const vocabPlan = planDeckDeletion(vocabRows, importId, deckName);

  let sentencesDeleted = 0;
  let vocabDeleted = 0;
  for (const id of sentencePlan.deleteIds) {
    if (await deleteSentence(id)) sentencesDeleted += 1;
  }
  for (const id of vocabPlan.deleteIds) {
    if (await deleteVocab(id)) vocabDeleted += 1;
  }
  return {
    sentencesDeleted,
    vocabDeleted,
    legacySentencesKept: sentencePlan.legacyKeptIds.length,
    legacyVocabKept: vocabPlan.legacyKeptIds.length,
  };
}
