/**
 * The vocabulary queue: words on their way into Renshuu, plus the blocklist of words the learner
 * ejected. The rules (`isBlockedWord`, `isSameWord`, `vocabQueueTab`) are pure and live in
 * `@sentence-bank/types`; this file is the DB side of them.
 */

import type { VocabBlocklistRow } from "@/db/schema";
import type {
  CreateVocabInput,
  OfferSkipReason,
  OfferWordInput,
  Vocab,
  VocabBlocklistEntry,
} from "@sentence-bank/types";

import { isBlockedWord, isSameWord } from "@sentence-bank/types";
import { and, asc, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { vocab, vocabBlocklist } from "@/db/schema";
import { invalidateMasteryProfile } from "@/services/discovery/profile";
import { lookupRenshuuWord, requireRenshuuApiKey } from "@/services/renshuu/words";
import { toIso } from "@/services/rows";
import { createVocabMany, toVocab } from "@/services/vocab";

function toEntry(row: VocabBlocklistRow): VocabBlocklistEntry {
  return {
    id: row.id,
    term: row.term,
    reading: row.reading,
    reason: row.reason,
    createdAt: toIso(row.createdAt),
  };
}

export async function listBlocklist(): Promise<VocabBlocklistEntry[]> {
  const rows = await db.select().from(vocabBlocklist).orderBy(asc(vocabBlocklist.term));
  return rows.map(toEntry);
}

/** Drop blocklisted words from a batch of creates. Used by the plain bulk-create path. */
export async function withoutBlocked<T extends { term: string; reading?: string | null }>(
  inputs: T[],
): Promise<T[]> {
  if (inputs.length === 0) return inputs;
  const blocklist = await listBlocklist();
  return blocklist.length === 0 ? inputs : inputs.filter(input => !isBlockedWord(blocklist, input));
}

export interface OfferResult {
  created: Vocab[];
  skipped: { term: string; reading: string | null; reason: OfferSkipReason }[];
}

/**
 * The one intake every word source should use: queue the words that are neither blocklisted nor
 * already known to the queue (in any state — an `added` word is in Renshuu, so it isn't re-queued).
 */
export async function offerWords(words: OfferWordInput[]): Promise<OfferResult> {
  const [blocklist, existing] = await Promise.all([
    listBlocklist(),
    db
      .select({
        term: vocab.term,
        reading: vocab.reading,
      })
      .from(vocab),
  ]);

  const accepted: CreateVocabInput[] = [];
  const skipped: OfferResult["skipped"] = [];
  for (const word of words) {
    const ref = {
      term: word.term.trim(),
      reading: word.reading?.trim() || null,
    };
    const reason: OfferSkipReason | null = isBlockedWord(blocklist, ref)
      ? "blocked"
      : [...existing, ...accepted].some(known => isSameWord(known, ref))
        ? "duplicate"
        : null;
    if (reason) {
      skipped.push({
        ...ref,
        reason,
      });
      continue;
    }
    accepted.push({
      term: ref.term,
      reading: ref.reading,
      meaning: word.meaning ?? null,
      language: word.language ?? "ja",
      sourceId: word.sourceId ?? null,
      notes: word.notes ?? null,
    });
  }

  return {
    created: await createVocabMany(accepted),
    skipped,
  };
}

async function setQueueState(ids: string[], queueState: Vocab["queueState"]): Promise<Vocab[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .update(vocab)
    .set({
      queueState,
    })
    .where(inArray(vocab.id, ids))
    .returning();
  return rows.map(toVocab);
}

/** The learner put these in Renshuu (pasted the bulk list, or added them by hand). */
export const markVocabAdded = (ids: string[]) => setQueueState(ids, "added");

/** Record what the learner saw in Renshuu for one word, without a lookup. */
export async function setRenshuuStatus(
  id: string,
  status: Vocab["renshuuStatus"],
): Promise<Vocab | null> {
  const [row] = await db
    .update(vocab)
    .set({
      renshuuStatus: status,
    })
    .where(eq(vocab.id, id))
    .returning();
  return row ? toVocab(row) : null;
}

async function block(term: string, reading: string | null, reason: string | null): Promise<void> {
  await db
    .insert(vocabBlocklist)
    .values({
      term: term.trim(),
      reading: reading?.trim() ?? "",
      reason: reason?.trim() || null,
    })
    .onConflictDoNothing();
}

/** Eject a word: it leaves the queue and goes on the blocklist. Null when the id doesn't exist. */
export async function ejectVocab(id: string, reason: string | null): Promise<Vocab | null> {
  const [updated] = await setQueueState([id], "ejected");
  if (!updated) return null;
  await block(updated.term, updated.reading, reason);
  invalidateMasteryProfile();
  return updated;
}

/** Put a word back in the queue, lifting any blocklist entry that covers it. */
export async function restoreVocab(id: string): Promise<Vocab | null> {
  const [updated] = await setQueueState([id], "queued");
  if (!updated) return null;
  const readings = ["", ...(updated.reading?.trim() ? [updated.reading.trim()] : [])];
  await db
    .delete(vocabBlocklist)
    .where(
      and(eq(vocabBlocklist.term, updated.term.trim()), inArray(vocabBlocklist.reading, readings)),
    );
  invalidateMasteryProfile();
  return updated;
}

/** Block a word that may not be in the queue at all; any queued copy of it is ejected too. */
export async function addToBlocklist(
  term: string,
  reading: string | null,
  reason: string | null,
): Promise<VocabBlocklistEntry[]> {
  await block(term, reading, reason);
  const queued = await db.select().from(vocab).where(eq(vocab.queueState, "queued"));
  const entry = [
    {
      term,
      reading: reading ?? "",
    },
  ];
  await setQueueState(
    queued.filter(row => isBlockedWord(entry, row)).map(row => row.id),
    "ejected",
  );
  // A blocked word is a word the learner won't study: i+1 and feedback ignore it from now on.
  invalidateMasteryProfile();
  return listBlocklist();
}

/**
 * Lift a blocklist entry. Ejected rows it covered go back to the queue, so "ejected" and "blocked"
 * never drift apart.
 */
export async function removeFromBlocklist(id: string): Promise<boolean> {
  const [entry] = await db.delete(vocabBlocklist).where(eq(vocabBlocklist.id, id)).returning();
  if (!entry) return false;
  const ejected = await db.select().from(vocab).where(eq(vocab.queueState, "ejected"));
  await setQueueState(
    ejected.filter(row => isBlockedWord([entry], row)).map(row => row.id),
    "queued",
  );
  invalidateMasteryProfile();
  return true;
}

export interface RenshuuCheckResult {
  /** The rows whose Renshuu status was (re)established. */
  checked: Vocab[];
  /** How many lookups came back in a shape that couldn't be read; those rows are left as they were. */
  unreadable: number;
}

/**
 * Ask Renshuu about each word, one at a time (it is a small personal API; no need to hammer it).
 * A word found already in a list or schedule is marked `added` — it never needed to be queued.
 */
export async function checkRenshuu(ids: string[]): Promise<RenshuuCheckResult> {
  const apiKey = await requireRenshuuApiKey();
  const rows = await db.select().from(vocab).where(inArray(vocab.id, ids));
  const checked: Vocab[] = [];
  let unreadable = 0;
  for (const row of rows) {
    const lookup = await lookupRenshuuWord(row, apiKey);
    if (!lookup) {
      unreadable += 1;
      continue;
    }
    const [updated] = await db
      .update(vocab)
      .set({
        renshuuStatus: lookup.status,
        renshuuWordId: lookup.wordId,
        renshuuCheckedAt: new Date(),
        ...(lookup.status === "studying" && row.queueState === "queued"
          ? {
              queueState: "added" as const,
            }
          : {}),
      })
      .where(eq(vocab.id, row.id))
      .returning();
    checked.push(toVocab(updated));
  }
  return {
    checked,
    unreadable,
  };
}
