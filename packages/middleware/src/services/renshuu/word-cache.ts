/**
 * Renshuu word status, cached as words are encountered. i+1 discovery and study feedback hand over
 * the words they meet that the profile doesn't already know; only those without a fresh cache entry
 * are looked up (`GET /v1/word/search`, one request each, a few per call), and the answers are
 * stored in `renshuu_word_cache`. Nothing is ever written to Renshuu, and nothing is fetched in bulk:
 * a learner with thousands of studied words would use up the rate limit.
 *
 * A failed lookup is never a failure of the caller: the word just stays unknown for this call. After
 * a 429, lookups pause for a while.
 */

import type { RenshuuWordCacheRow } from "@/db/schema";
import type { RenshuuWordLookup, WordRef } from "@sentence-bank/types";

import { inArray, sql } from "drizzle-orm";

import { db } from "@/db";
import { renshuuWordCache } from "@/db/schema";
import { lookupRenshuuWord } from "@/services/renshuu/words";
import { getRenshuuApiKey } from "@/services/settings";

const DAY_MS = 24 * 60 * 60_000;
/**
 * How long an answer is trusted before the word is looked up again when next met. A studied word is
 * kept for good: words rarely stop being known, so it is never asked about again.
 */
export const RENSHUU_WORD_CACHE_TTL_MS = {
  studying: Number.POSITIVE_INFINITY,
  available: 7 * DAY_MS,
  not_found: 30 * DAY_MS,
} as const;
/** Lookups per discovery or feedback call; the rest of the words are looked up on later calls. */
export const MAX_RENSHUU_LOOKUPS_PER_CALL = 8;
const LOOKUP_CONCURRENCY = 2;
/** After a 429, no lookups for this long. */
export const RENSHUU_LOOKUP_PAUSE_MS = 15 * 60_000;

let pausedUntil = 0;

export type CachedRenshuuWord = Pick<
  RenshuuWordCacheRow,
  "term" | "status" | "wordId" | "checkedAt"
>;

export function isFreshRenshuuWord(
  entry: Pick<CachedRenshuuWord, "status" | "checkedAt">,
  now: number,
): boolean {
  return now - entry.checkedAt.getTime() < RENSHUU_WORD_CACHE_TTL_MS[entry.status];
}

export interface WordCacheDeps {
  now?: number;
  max?: number;
  apiKey?: () => Promise<string | null>;
  lookup?: (word: WordRef, apiKey: string) => Promise<RenshuuWordLookup | null>;
  load?: (terms: string[]) => Promise<CachedRenshuuWord[]>;
  store?: (entries: CachedRenshuuWord[]) => Promise<void>;
}

const defaultLoad = (terms: string[]) =>
  db.select().from(renshuuWordCache).where(inArray(renshuuWordCache.term, terms));

async function defaultStore(entries: CachedRenshuuWord[]): Promise<void> {
  await db
    .insert(renshuuWordCache)
    .values(entries)
    .onConflictDoUpdate({
      target: renshuuWordCache.term,
      set: {
        status: sql`excluded.status`,
        wordId: sql`excluded.word_id`,
        checkedAt: sql`excluded.checked_at`,
      },
    });
}

/**
 * Look up, in Renshuu, the given words (most important first) that have no fresh cache entry, at
 * most `max` of them, and store the answers. Returns only the newly stored entries. Without a key,
 * while paused, or when Renshuu fails, returns what it managed (possibly nothing) and never throws.
 */
export async function lookUpUncachedRenshuuWords(
  terms: string[],
  deps: WordCacheDeps = {},
): Promise<CachedRenshuuWord[]> {
  const now = deps.now ?? Date.now();
  const unique = [...new Set(terms.filter(Boolean))];
  if (unique.length === 0 || now < pausedUntil) return [];
  const apiKey = await (deps.apiKey ?? getRenshuuApiKey)();
  if (!apiKey) return [];

  const cached = new Map((await (deps.load ?? defaultLoad)(unique)).map(e => [e.term, e]));
  const due = unique
    .filter(term => {
      const entry = cached.get(term);
      return !entry || !isFreshRenshuuWord(entry, now);
    })
    .slice(0, deps.max ?? MAX_RENSHUU_LOOKUPS_PER_CALL);

  const lookup = deps.lookup ?? lookupRenshuuWord;
  const found: CachedRenshuuWord[] = [];
  let stop = false;
  const queue = [...due];
  const worker = async () => {
    while (!stop && queue.length > 0) {
      const term = queue.shift()!;
      try {
        const result = await lookup(
          {
            term,
            reading: null,
          },
          apiKey,
        );
        // An unreadable answer is not stored: better unknown than a wrong "not found".
        if (result)
          found.push({
            term,
            status: result.status,
            wordId: result.wordId,
            checkedAt: new Date(now),
          });
      } catch (err) {
        stop = true;
        if (err instanceof Error && /\b429\b/.test(err.message))
          pausedUntil = now + RENSHUU_LOOKUP_PAUSE_MS;
      }
    }
  };
  await Promise.all(
    Array.from(
      {
        length: Math.min(LOOKUP_CONCURRENCY, due.length),
      },
      worker,
    ),
  );

  if (found.length > 0) {
    try {
      await (deps.store ?? defaultStore)(found);
    } catch {
      return [];
    }
  }
  return found;
}

/** Every cached answer, for the profile build. */
export async function loadRenshuuWordCache(): Promise<CachedRenshuuWord[]> {
  return db.select().from(renshuuWordCache);
}

/** For tests: forget a 429 pause. */
export function resetRenshuuLookupPause(): void {
  pausedUntil = 0;
}
