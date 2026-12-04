/**
 * The vocabulary **queue**.
 *
 * Renshuu is where the learner's vocabulary lives and is studied. TripTap's `vocab` table is not a
 * second word bank — it is the queue of words on their way there:
 *
 * - words Renshuu's dictionary has but the learner hasn't added yet (copy them across in bulk);
 * - words Renshuu's dictionary doesn't have, which have to be added there by hand;
 * - words the learner decided aren't worth studying, **ejected** onto a blocklist so no source
 *   (AI lessons, captures, word notes, imports) can queue them again.
 *
 * A word already being studied in Renshuu never needs to sit here at all. The pure rules live in
 * this file so the API and the client agree on what is blocked and which tab a word belongs to.
 */

import { z } from "zod";

import { objectJsonSchema } from "./json-schema.js";

/**
 * Where a word stands in the queue.
 *
 * - `queued` — waiting to go into Renshuu.
 * - `added` — it's in Renshuu now (copied across, added by hand, or found already being studied).
 *   The row is kept so sentence links and source references still resolve.
 * - `ejected` — not worth studying; also on the blocklist.
 */
export const VOCAB_QUEUE_STATES = ["queued", "added", "ejected"] as const;
export type VocabQueueState = (typeof VOCAB_QUEUE_STATES)[number];

/**
 * What a Renshuu lookup said about the word.
 *
 * - `unchecked` — never looked up (or the lookup couldn't be read).
 * - `available` — in Renshuu's dictionary, not in any of the learner's lists or schedules.
 * - `studying` — already in one of the learner's lists or schedules.
 * - `not_found` — Renshuu's dictionary has no such word; it must be added there by hand.
 */
export const RENSHUU_WORD_STATUSES = ["unchecked", "available", "studying", "not_found"] as const;
export type RenshuuWordStatus = (typeof RENSHUU_WORD_STATUSES)[number];

/** The queue tabs a `queued` word can appear under. */
export type VocabQueueTab = "to-add" | "not-in-renshuu";

/** The slice of a vocab item the queue rules read. */
export interface QueueWord {
  queueState: VocabQueueState;
  renshuuStatus: RenshuuWordStatus;
}

/**
 * Which queue tab a word shows under, or null when it isn't in the queue. Unchecked words sit with
 * the copy-across ones: most words are in Renshuu's dictionary, and the bulk import itself reports
 * the ones that aren't.
 */
export function vocabQueueTab(word: QueueWord): VocabQueueTab | null {
  if (word.queueState !== "queued") return null;
  return word.renshuuStatus === "not_found" ? "not-in-renshuu" : "to-add";
}

/** One blocklisted word. `reading` is `""` when the entry blocks the term under any reading. */
export interface VocabBlocklistEntry {
  id: string;
  term: string;
  reading: string;
  /** Why it was ejected, if the learner said. */
  reason: string | null;
  createdAt: string;
}

/** A term/reading pair, as every word source can supply it. */
export interface WordRef {
  term: string;
  reading?: string | null;
}

const norm = (value: string | null | undefined) => (value ?? "").trim();

/**
 * True when `word` is blocked. A blocklist entry matches on the term, and on the reading only when
 * **both** sides have one — so ejecting 上手 (じょうず) doesn't block 上手 (うわて), while a word noted
 * without a reading is still caught by an entry for the same term.
 */
export function isBlockedWord(blocklist: Pick<VocabBlocklistEntry, "term" | "reading">[], word: WordRef): boolean {
  const term = norm(word.term);
  const reading = norm(word.reading);
  return blocklist.some(entry =>
    norm(entry.term) === term
    && (!norm(entry.reading) || !reading || norm(entry.reading) === reading));
}

/** True when two words are the same queue entry: same term, and the same reading when both have one. */
export function isSameWord(a: WordRef, b: WordRef): boolean {
  if (norm(a.term) !== norm(b.term)) return false;
  const ra = norm(a.reading);
  const rb = norm(b.reading);
  return !ra || !rb || ra === rb;
}

/** A word offered to the queue by any source. */
export const offerWordSchema = z.object({
  term: z.string().min(1),
  reading: z.string().nullable().optional(),
  meaning: z.string().nullable().optional(),
  language: z.string().min(1).optional(),
  sourceId: z.guid().nullable().optional(),
  notes: z.string().nullable().optional(),
});
export type OfferWordInput = z.infer<typeof offerWordSchema>;

/** Body of `POST /api/vocab/offer`. */
export const offerWordsSchema = z.object({
  words: z.array(offerWordSchema).min(1),
});
export const offerWordsJsonSchema = objectJsonSchema(offerWordsSchema);

/** Why an offered word was not queued. */
export type OfferSkipReason = "blocked" | "duplicate";

/** Body of the routes that act on several queue rows at once. */
export const vocabIdsSchema = z.object({
  ids: z.array(z.guid()).min(1).max(200),
});
export const vocabIdsJsonSchema = objectJsonSchema(vocabIdsSchema);

/** Body of `POST /api/vocab/:id/eject`. */
export const ejectVocabSchema = z.object({
  reason: z.string().nullable().optional(),
});
export const ejectVocabJsonSchema = objectJsonSchema(ejectVocabSchema);

/**
 * Body of `POST /api/vocab/:id/renshuu-status` — the learner saying what Renshuu told them, for when
 * the bulk import reported a word it couldn't find (or the lookup isn't configured).
 */
export const setRenshuuStatusSchema = z.object({
  status: z.enum(RENSHUU_WORD_STATUSES),
});
export const setRenshuuStatusJsonSchema = objectJsonSchema(setRenshuuStatusSchema);

/** Body of `POST /api/vocab-blocklist` — block a word that may not be in the queue at all. */
export const blockWordSchema = z.object({
  term: z.string().min(1),
  reading: z.string().nullable().optional(),
  reason: z.string().nullable().optional(),
});
export type BlockWordInput = z.infer<typeof blockWordSchema>;
export const blockWordJsonSchema = objectJsonSchema(blockWordSchema);

/* ── Reading a Renshuu word lookup ───────────────────────────────────────────────────────────── */

/** What one Renshuu lookup established about a word. */
export interface RenshuuWordLookup {
  status: Exclude<RenshuuWordStatus, "unchecked">;
  /** Renshuu's id for the matched dictionary word; null when not found. */
  wordId: string | null;
  /** The learner's `user_data.mastery_avg_perc` (0–100), only when Renshuu sent one. */
  masteryPerc?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const nonEmptyArray = (value: unknown) => Array.isArray(value) && value.length > 0;

/** True when a Renshuu word entry reports the learner has it in a list or schedule. */
function isStudied(entry: Record<string, unknown>): boolean {
  const presence = entry.presence;
  return isRecord(presence) && (nonEmptyArray(presence.lists) || nonEmptyArray(presence.scheds));
}

/**
 * Interpret the body of Renshuu's `GET /v1/word/search` for one word.
 *
 * The response shape is taken from a third-party client's documentation rather than Renshuu's own,
 * so this reads it defensively: the word list is looked for under `words` and then under any
 * top-level array, and each entry is matched on `kanji_full` / `hiragana_full`. Returns **null**
 * when the body isn't recognisable at all — the caller then leaves the word `unchecked` rather than
 * wrongly declaring it missing from Renshuu.
 */
export function readRenshuuWordSearch(body: unknown, word: WordRef): RenshuuWordLookup | null {
  if (!isRecord(body)) return null;
  const list = Array.isArray(body.words)
    ? body.words
    : Object.values(body).find(v => Array.isArray(v) && v.every(isRecord));
  if (!Array.isArray(list)) return null;

  const term = norm(word.term);
  const reading = norm(word.reading);
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const match = list.filter(isRecord).find((entry) => {
    const kanji = text(entry.kanji_full);
    const kana = text(entry.hiragana_full);
    if (kanji !== term && kana !== term) return false;
    return !reading || !kana || kana === reading || kana === term;
  });

  if (!match) {
    return {
      status: "not_found",
      wordId: null,
    };
  }
  const id = match.id;
  const rawPerc = isRecord(match.user_data) ? match.user_data.mastery_avg_perc : null;
  const perc = typeof rawPerc === "number" || (typeof rawPerc === "string" && rawPerc.trim()) ? Number(rawPerc) : Number.NaN;
  return {
    status: isStudied(match) ? "studying" : "available",
    wordId: typeof id === "string" || typeof id === "number" ? String(id) : null,
    ...(Number.isFinite(perc)
      ? {
        masteryPerc: Math.min(100, Math.max(0, perc)),
      }
      : {}),
  };
}
