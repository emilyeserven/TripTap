/**
 * Read-only search of renshuu.org's grammar dictionary (`GET /v1/grammar/search`), so a grammar
 * point can be linked to its Renshuu entry by id. Nothing is written to Renshuu.
 *
 * The response shape comes from a third-party client's documentation (the `renshuu` Ruby gem), so
 * it is read by the shared, defensive `readRenshuuGrammarSearch`; a body it can't read is a 502
 * rather than a wrong "no results".
 */

import type { RenshuuGrammarEntry } from "@sentence-bank/types";

import { readRenshuuGrammarSearch } from "@sentence-bank/types";

import { fetchJsonWithTimeout } from "@/services/http";
import { RenshuuUnavailableError } from "@/services/renshuu/errors";
import { requireRenshuuApiKey } from "@/services/renshuu/words";

const DEFAULT_BASE_URL = "https://api.renshuu.org";
const REQUEST_TIMEOUT_MS = 10_000;

/** Search Renshuu's grammar entries; at most `limit` (default 10). */
export async function searchRenshuuGrammar(
  query: string,
  limit = 10,
): Promise<RenshuuGrammarEntry[]> {
  const apiKey = await requireRenshuuApiKey();
  const base = process.env.RENSHUU_API_URL?.trim() || DEFAULT_BASE_URL;
  const params = new URLSearchParams({
    value: query.trim(),
  });
  const body = await fetchJsonWithTimeout<unknown>(
    `${base.replace(/\/+$/, "")}/v1/grammar/search?${params.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    },
    "Renshuu",
    message => new RenshuuUnavailableError(message),
    REQUEST_TIMEOUT_MS,
  );
  const entries = readRenshuuGrammarSearch(body);
  if (!entries)
    throw new RenshuuUnavailableError(
      "Renshuu answered the grammar search in a shape TripTap can't read",
    );
  return entries.slice(0, limit);
}
