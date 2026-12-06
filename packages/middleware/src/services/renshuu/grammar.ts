/**
 * Read-only search of renshuu.org's grammar dictionary (`GET /v1/grammar/search`), so a grammar
 * point can be linked to its Renshuu entry by id. Nothing is written to Renshuu.
 *
 * The response shape comes from a third-party client's documentation (the `renshuu` Ruby gem), so
 * it is read by the shared, defensive `readRenshuuGrammarSearch`; a body it can't read is a 502
 * rather than a wrong "no results".
 */

import {
  type JlptLevel,
  readRenshuuGrammarEntry,
  readRenshuuGrammarSearch,
  type RenshuuGrammarEntry,
} from "@sentence-bank/types";
import { fetchJsonWithTimeout } from "@/services/http";
import { RenshuuUnavailableError } from "@/services/renshuu/errors";
import { requireRenshuuApiKey } from "@/services/renshuu/words";

const DEFAULT_BASE_URL = "https://api.renshuu.org";
const REQUEST_TIMEOUT_MS = 10_000;

async function getRenshuu(path: string): Promise<unknown> {
  const apiKey = await requireRenshuuApiKey();
  const base = process.env.RENSHUU_API_URL?.trim() || DEFAULT_BASE_URL;
  return fetchJsonWithTimeout<unknown>(
    `${base.replace(/\/+$/, "")}${path}`,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    },
    "Renshuu",
    message => new RenshuuUnavailableError(message),
    REQUEST_TIMEOUT_MS,
  );
}

/** Search Renshuu's grammar entries; at most `limit` (default 10). */
export async function searchRenshuuGrammar(query: string, limit = 10): Promise<RenshuuGrammarEntry[]> {
  const params = new URLSearchParams({
    value: query.trim(),
  });
  const body = await getRenshuu(`/v1/grammar/search?${params.toString()}`);
  const entries = readRenshuuGrammarSearch(body);
  if (!entries) throw new RenshuuUnavailableError("Renshuu answered the grammar search in a shape TripTap can't read");
  return entries.slice(0, limit);
}

/**
 * Renshuu's JLPT tag for one grammar entry (`GET /v1/grammar/{id}`). `answered` is false when Renshuu
 * couldn't be asked or its answer couldn't be read (worth asking again later); `jlpt` is null when it
 * answered without a level. Never throws, so a caller never fails because of it.
 */
export async function fetchRenshuuGrammarJlpt(id: string): Promise<{ answered: boolean;
  jlpt: JlptLevel | null; }> {
  try {
    const entry = readRenshuuGrammarEntry(await getRenshuu(`/v1/grammar/${encodeURIComponent(id)}`));
    return {
      answered: entry !== null,
      jlpt: entry?.jlpt ?? null,
    };
  }
  catch {
    return {
      answered: false,
      jlpt: null,
    };
  }
}
