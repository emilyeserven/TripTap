/**
 * Wire contract for `POST /api/study/feedback` (rate a sentence easy / i+1 / hard) and the read-only
 * Renshuu word sync behind the i+1 profile.
 *
 * Feedback is an append-only event. The i+1 profile folds the events, in order, over what TripTap
 * derives on read, as a moving average toward a value per rating: the target moves most, the other
 * units a little. Nothing is ever written to Renshuu.
 */

import type { SentenceRef, UnitRef } from "./discovery.js";

export const FEEDBACK_DIFFICULTIES = ["easy", "i+1", "hard"] as const;
export type FeedbackDifficulty = (typeof FEEDBACK_DIFFICULTIES)[number];

export interface StudyFeedbackInput {
  /** The sentence as shown (needed: Renshuu and Tatoeba sentences aren't stored in TripTap). */
  text: string;
  /** Where the sentence lives, e.g. a discovery result's `ref`. */
  ref?: SentenceRef;
  difficulty: FeedbackDifficulty;
  /** What the sentence was practising, e.g. the discovery target. */
  target?: UnitRef;
  /** Shorthand for a grammar target. Must be a settled grammar point. */
  grammarPointId?: string;
}

/** How one unit's mastery moved. */
export interface MasteryChange {
  unit: UnitRef;
  /** The word or the grammar point's title. */
  label: string;
  /** `target`: what was practised; `blamed`: the least-known other part of a hard sentence; `other`. */
  role: "target" | "blamed" | "other";
  before: number;
  after: number;
}

export interface StudyFeedbackResult {
  id: string;
  difficulty: FeedbackDifficulty;
  createdAt: string;
  /** Only units whose mastery changed (or the blamed unit, even when it didn't). */
  changes: MasteryChange[];
  /**
   * Words the learner could queue: the blamed word of a hard sentence when it is neither in Renshuu
   * nor in TripTap's vocab queue. Offer it; queue only if they agree (`POST /api/vocab/offer`).
   */
  suggestQueue: { lemma: string;
    label: string; }[];
}

export interface StudyFeedbackEntry {
  id: string;
  difficulty: FeedbackDifficulty;
  sentenceSource: string;
  sentenceRef: string | null;
  sentenceText: string;
  target: UnitRef | null;
  grammarPointId: string | null;
  units: UnitRef[];
  createdAt: string;
}

/** Moving-average parameters: where each rating pulls the target, and how fast. */
export const FEEDBACK_TARGET_VALUE: Record<FeedbackDifficulty, number> = {
  "easy": 0.9,
  "i+1": 0.6,
  "hard": 0.3,
};
export const FEEDBACK_TARGET_RATE = 0.3;
/** An easy sentence nudges every other unit toward fully known. */
export const FEEDBACK_EASY_OTHERS_RATE = 0.05;
/** A hard sentence pulls the least-known other unit down toward this, if it was above it. */
export const FEEDBACK_HARD_BLAME_VALUE = 0.5;

/* ── Renshuu word sync ────────────────────────────────────────────────────────────────────────── */

/** One studied word from a Renshuu vocab schedule. */
export interface RenshuuStudiedWord {
  id: string;
  kanji: string | null;
  kana: string | null;
  /** `user_data.mastery_avg_perc` (0–100), or null when absent. */
  masteryPerc: number | null;
}

export interface RenshuuWordSyncResult {
  syncedAt: string;
  /** Distinct words stored. */
  words: number;
  schedules: { id: string;
    name: string;
    words: number;
    pages: number; }[];
  /** Entries Renshuu sent that couldn't be read (no id, or no text). */
  skippedTerms: number;
}

export interface RenshuuWordSyncStatus {
  lastSyncedAt: string | null;
  words: number;
  running: boolean;
  /** The last sync's error message, if it failed; cleared by a successful sync. */
  lastError: string | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/**
 * Read one page of Renshuu's `GET /v1/schedule/{id}/list`. The shape comes from a third-party client's
 * documentation (`contents.terms`), so it is read defensively: the term list is looked for under
 * `contents.terms`, then `terms`. Returns null when no term list is found at all, so the caller can
 * refuse to replace the stored words with nothing.
 */
export function readRenshuuScheduleTerms(body: unknown): {
  terms: RenshuuStudiedWord[];
  skipped: number;
  totalPages: number | null;
} | null {
  if (!isRecord(body)) return null;
  const contents = isRecord(body.contents) ? body.contents : body;
  const list = Array.isArray(contents.terms) ? contents.terms : Array.isArray(body.terms) ? body.terms : null;
  if (!list) return null;
  const terms: RenshuuStudiedWord[] = [];
  let skipped = 0;
  for (const raw of list) {
    const entry = isRecord(raw) ? raw : null;
    const id = entry && (typeof entry.id === "string" || typeof entry.id === "number") ? String(entry.id) : null;
    const kanji = entry ? text(entry.kanji_full) : null;
    const kana = entry ? text(entry.hiragana_full) : null;
    if (!entry || !id || (!kanji && !kana)) {
      skipped++;
      continue;
    }
    const perc = isRecord(entry.user_data) ? num(entry.user_data.mastery_avg_perc) : null;
    terms.push({
      id,
      kanji,
      kana,
      masteryPerc: perc === null ? null : Math.min(100, Math.max(0, perc)),
    });
  }
  const totalPages = num(contents.total_pg) ?? num(body.total_pg) ?? num(contents.total_pages) ?? null;
  return {
    terms,
    skipped,
    totalPages,
  };
}
