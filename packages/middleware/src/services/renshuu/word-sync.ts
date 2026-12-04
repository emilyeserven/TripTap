/**
 * Read-only mirror of the learner's studied Renshuu vocabulary into `renshuu_words`, the i+1
 * profile's main word signal. Pages through every vocab schedule's studied terms
 * (`GET /v1/schedule/{id}/list?group=studied&pg=N`) and replaces the table in one transaction.
 * Nothing is ever written to Renshuu.
 *
 * The list endpoint's shape comes from a third-party client's documentation, so the parsing
 * (`readRenshuuScheduleTerms`) is defensive, and a body it can't read fails the sync rather than
 * wiping the stored words.
 */

import type { RenshuuStudiedWord, RenshuuWordSyncResult, RenshuuWordSyncStatus } from "@sentence-bank/types";

import { readRenshuuScheduleTerms, readRenshuuSchedules } from "@sentence-bank/types";
import { count, max } from "drizzle-orm";
import { db } from "@/db";
import { renshuuWords } from "@/db/schema";
import { RenshuuNotConfiguredError, RenshuuUnavailableError } from "@/services/renshuu/errors";
import { renshuuGet } from "@/services/renshuu/stats";
import { getRenshuuApiKey } from "@/services/settings";

/** A runaway guard: Renshuu pages are small, and no learner has this many studied words. */
const MAX_PAGES_PER_SCHEDULE = 200;
const PAGE_TIMEOUT_MS = 15_000;
const INSERT_CHUNK = 500;
/** How old the mirror may get before the profile refreshes it in the background. */
export const RENSHUU_WORDS_MAX_AGE_MS = 24 * 60 * 60_000;
/** After a failed background refresh, wait this long before trying again. */
const RETRY_AFTER_MS = 60 * 60_000;

let running: Promise<RenshuuWordSyncResult> | null = null;
let lastError: string | null = null;
let lastAttemptAt = 0;

export type RenshuuGet = (path: string, apiKey: string, timeoutMs?: number) => Promise<unknown>;

/** Fetch every studied word of every vocab schedule. Pure of the database, for tests. */
export async function fetchStudiedWords(apiKey: string, get: RenshuuGet = renshuuGet): Promise<{
  words: Map<string, RenshuuStudiedWord & { scheduleIds: string[] }>;
  schedules: RenshuuWordSyncResult["schedules"];
  skippedTerms: number;
}> {
  const schedules = readRenshuuSchedules(await get("/v1/schedule", apiKey));
  if (!schedules) throw new RenshuuUnavailableError("Renshuu's schedule list was unreadable");

  const words = new Map<string, RenshuuStudiedWord & { scheduleIds: string[] }>();
  const report: RenshuuWordSyncResult["schedules"] = [];
  let skippedTerms = 0;
  // A schedule without a book type is read too: a kanji or grammar term has no `kanji_full`/`hiragana_full`
  // word fields, so it is skipped rather than stored.
  for (const schedule of schedules.filter(s => s.bookType === "vocab" || s.bookType === null)) {
    let pages = 0;
    let found = 0;
    for (let pg = 1; pg <= MAX_PAGES_PER_SCHEDULE; pg++) {
      const params = new URLSearchParams({
        group: "studied",
        pg: String(pg),
      });
      const body = await get(`/v1/schedule/${encodeURIComponent(schedule.id)}/list?${params}`, apiKey, PAGE_TIMEOUT_MS);
      const page = readRenshuuScheduleTerms(body);
      if (!page) {
        throw new RenshuuUnavailableError(`Renshuu's word list for schedule "${schedule.name}" was unreadable`);
      }
      pages++;
      skippedTerms += page.skipped;
      for (const term of page.terms) {
        const existing = words.get(term.id);
        if (existing) {
          if (!existing.scheduleIds.includes(schedule.id)) existing.scheduleIds.push(schedule.id);
        }
        else {
          words.set(term.id, {
            ...term,
            scheduleIds: [schedule.id],
          });
          found++;
        }
      }
      if (page.terms.length === 0 || (page.totalPages !== null && pg >= page.totalPages)) break;
    }
    report.push({
      id: schedule.id,
      name: schedule.name,
      words: found,
      pages,
    });
  }
  return {
    words,
    schedules: report,
    skippedTerms,
  };
}

async function runSync(get: RenshuuGet): Promise<RenshuuWordSyncResult> {
  lastAttemptAt = Date.now();
  try {
    const apiKey = await getRenshuuApiKey();
    if (!apiKey) throw new RenshuuNotConfiguredError();
    const {
      words, schedules, skippedTerms,
    } = await fetchStudiedWords(apiKey, get);
    const syncedAt = new Date();
    const rows = [...words.values()].map(w => ({
      wordId: w.id,
      kanji: w.kanji,
      kana: w.kana,
      masteryPerc: w.masteryPerc === null ? null : Math.round(w.masteryPerc),
      scheduleIds: w.scheduleIds,
      syncedAt,
    }));
    await db.transaction(async (tx) => {
      await tx.delete(renshuuWords);
      for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
        await tx.insert(renshuuWords).values(rows.slice(i, i + INSERT_CHUNK));
      }
    });
    lastError = null;
    return {
      syncedAt: syncedAt.toISOString(),
      words: rows.length,
      schedules,
      skippedTerms,
    };
  }
  catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    throw err;
  }
}

/**
 * Sync now. A sync already in flight is joined rather than started twice. Throws
 * {@link RenshuuNotConfiguredError} without a key, {@link RenshuuUnavailableError} when Renshuu fails
 * or sends something unreadable (the stored words are then left as they were).
 */
export async function syncRenshuuWords(get: RenshuuGet = renshuuGet): Promise<RenshuuWordSyncResult> {
  running ??= runSync(get).finally(() => {
    running = null;
  });
  return running;
}

export async function getRenshuuWordSyncStatus(): Promise<RenshuuWordSyncStatus> {
  const [row] = await db.select({
    words: count(),
    lastSyncedAt: max(renshuuWords.syncedAt),
  }).from(renshuuWords);
  return {
    lastSyncedAt: row?.lastSyncedAt ? new Date(row.lastSyncedAt).toISOString() : null,
    words: row?.words ?? 0,
    running: running !== null,
    lastError,
  };
}

/**
 * Start a background sync when the mirror is missing or over a day old and a key is set. Never waits
 * and never throws: the i+1 profile calls it on every rebuild and uses whatever is stored meanwhile.
 */
export function refreshRenshuuWordsIfStale(lastSyncedAt: Date | null, now = Date.now()): void {
  if (running || now - lastAttemptAt < RETRY_AFTER_MS) return;
  if (lastSyncedAt && now - lastSyncedAt.getTime() < RENSHUU_WORDS_MAX_AGE_MS) return;
  lastAttemptAt = now;
  void getRenshuuApiKey()
    .then(key => (key ? syncRenshuuWords() : undefined))
    .catch(() => {
      // Recorded in `lastError`; the profile keeps using the stored words.
    });
}
