/**
 * Candidate pools for i+1 discovery: Renshuu and Tatoeba (live search through the existing proxies),
 * the learner's sentence bank, and AI-lesson sentences (a last-resort fill only). The learner's own
 * (`mine`) sentences are never a pool. Upstream results are cached for a day per search.
 */

import type { Candidate } from "@/services/discovery/select";
import type { DiscoverySource, DiscoveryShortfall } from "@sentence-bank/types";

import { and, eq, ilike, isNull, ne, notInArray, or, sql } from "drizzle-orm";

import { db } from "@/db";
import { aiLessonSourceSentences, sentences } from "@/db/schema";
import { searchExampleSentences as searchRenshuu } from "@/services/renshuu";
import { RenshuuNotConfiguredError } from "@/services/renshuu/errors";
import { searchExampleSentences as searchTatoeba } from "@/services/tatoeba";

/** How many candidates to pull from each pool before filtering. */
const POOL_LIMIT = {
  "renshuu": 20,
  "tatoeba": 20,
  "bank": 50,
  "ai-lesson": 30,
} as const;
const UPSTREAM_TTL_MS = 24 * 60 * 60_000;
const UPSTREAM_CACHE_LIMIT = 200;

export interface PoolQuery {
  /** Text to search for. */
  search: string;
  /** For a grammar target: its Grammar-source tag, so tagged bank sentences are candidates too. */
  tagId: string | null;
}

export type PoolResult =
  | { ok: true; candidates: Candidate[] }
  | { ok: false; reason: Exclude<DiscoveryShortfall["reason"], "not-enough-matches"> };

export type PoolFetcher = (query: PoolQuery) => Promise<PoolResult>;

const upstreamCache = new Map<string, { at: number; candidates: Candidate[] }>();

async function cachedUpstream(key: string, load: () => Promise<Candidate[]>): Promise<Candidate[]> {
  const hit = upstreamCache.get(key);
  if (hit && Date.now() - hit.at < UPSTREAM_TTL_MS) return hit.candidates;
  const candidates = await load();
  if (upstreamCache.size >= UPSTREAM_CACHE_LIMIT) {
    const oldest = upstreamCache.keys().next().value;
    if (oldest !== undefined) upstreamCache.delete(oldest);
  }
  upstreamCache.set(key, {
    at: Date.now(),
    candidates,
  });
  return candidates;
}

async function upstream(load: () => Promise<Candidate[]>): Promise<PoolResult> {
  try {
    return {
      ok: true,
      candidates: await load(),
    };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof RenshuuNotConfiguredError ? "not-configured" : "unavailable",
    };
  }
}

const renshuuPool: PoolFetcher = ({ search }) =>
  upstream(() =>
    cachedUpstream(`renshuu:${search}`, async () =>
      (await searchRenshuu(search, POOL_LIMIT.renshuu)).map(s => ({
        source: "renshuu" as const,
        ref: {
          source: "renshuu" as const,
          externalId: String(s.id),
        },
        text: s.text,
        reading: s.reading,
        translation: s.translation,
        license: null,
      })),
    ),
  );

const tatoebaPool: PoolFetcher = ({ search }) =>
  upstream(() =>
    cachedUpstream(`tatoeba:${search}`, async () =>
      (await searchTatoeba(search, POOL_LIMIT.tatoeba)).map(s => ({
        source: "tatoeba" as const,
        ref: {
          source: "tatoeba" as const,
          externalId: String(s.id),
        },
        text: s.text,
        reading: s.reading,
        translation: s.translation,
        license: `Tatoeba #${s.id}${s.owner ? ` by ${s.owner}` : ""}, ${s.license}`,
      })),
    ),
  );

const escapeLike = (text: string) => text.replace(/[\\%_]/g, ch => `\\${ch}`);

/**
 * The `ILIKE` pattern for the local pools. A dictionary-form ending is dropped so conjugated forms match
 * too (食べる → 食べ matches 食べた, てしまう → てしま matches てしまった); the analyzer then confirms
 * the target is really there.
 */
export function likePattern(search: string): string {
  const stem =
    search.length >= 2 && /[うくぐすつぬぶむるい]$/.test(search) ? search.slice(0, -1) : search;
  return `%${escapeLike(stem)}%`;
}

const bankPool: PoolFetcher = async ({ search, tagId }) => {
  const textMatch = ilike(sentences.text, likePattern(search));
  const rows = await db
    .select({
      id: sentences.id,
      text: sentences.text,
      reading: sentences.reading,
      translation: sentences.translation,
    })
    .from(sentences)
    .where(
      and(
        eq(sentences.kind, "bank"),
        // The learner's own (promoted) sentences are never model sentences; AI text is a fallback only.
        or(isNull(sentences.authorship), notInArray(sentences.authorship, ["me", "ai"])),
        ne(sentences.sortState, "set_aside"),
        tagId
          ? or(
              textMatch,
              sql`${sentences.terms} @> ${JSON.stringify([
                {
                  id: tagId,
                },
              ])}::jsonb`,
            )
          : textMatch,
      ),
    )
    .limit(POOL_LIMIT.bank);
  return {
    ok: true,
    candidates: rows.map(r => ({
      source: "bank" as const,
      ref: {
        source: "bank" as const,
        id: r.id,
      },
      text: r.text,
      reading: r.reading ?? null,
      translation: r.translation,
      license: null,
    })),
  };
};

const aiLessonPool: PoolFetcher = async ({ search }) => {
  const rows = await db
    .select({
      id: aiLessonSourceSentences.id,
      jp: aiLessonSourceSentences.jp,
      en: aiLessonSourceSentences.en,
    })
    .from(aiLessonSourceSentences)
    .where(ilike(aiLessonSourceSentences.jp, likePattern(search)))
    .limit(POOL_LIMIT["ai-lesson"]);
  return {
    ok: true,
    candidates: rows.map(r => ({
      source: "ai-lesson" as const,
      ref: {
        source: "ai-lesson" as const,
        id: r.id,
      },
      text: r.jp,
      reading: null,
      translation: r.en,
      license: null,
    })),
  };
};

export const DEFAULT_POOLS: Record<DiscoverySource, PoolFetcher> = {
  "renshuu": renshuuPool,
  "tatoeba": tatoebaPool,
  "bank": bankPool,
  "ai-lesson": aiLessonPool,
};
