/**
 * Read-only lookup of one word in Renshuu's dictionary (`GET /v1/word/search`), used by the
 * vocabulary queue to tell "copy it across", "already studying" and "Renshuu doesn't have it" apart.
 *
 * Nothing is ever written to Renshuu: words go across by copy and paste. The response shape comes
 * from a third-party client's documentation, so the parsing (`readRenshuuWordSearch`, shared types)
 * is defensive and an unrecognisable body yields null rather than a wrong "not found".
 */

import type { RenshuuWordLookup, WordRef } from "@sentence-bank/types";

import { readRenshuuWordSearch } from "@sentence-bank/types";

import { fetchJsonWithTimeout } from "@/services/http";
import { RenshuuNotConfiguredError, RenshuuUnavailableError } from "@/services/renshuu/errors";
import { getRenshuuApiKey } from "@/services/settings";

const DEFAULT_BASE_URL = "https://api.renshuu.org";
const REQUEST_TIMEOUT_MS = 10_000;

/** Resolve the learner's key once, so a batch of lookups doesn't re-read settings per word. */
export async function requireRenshuuApiKey(): Promise<string> {
  const apiKey = await getRenshuuApiKey();
  if (!apiKey) throw new RenshuuNotConfiguredError();
  return apiKey;
}

/**
 * Look one word up. Returns null when Renshuu answered with something this can't read. Throws
 * {@link RenshuuUnavailableError} on a network/timeout/non-2xx failure (incl. a rejected key).
 */
export async function lookupRenshuuWord(
  word: WordRef,
  apiKey: string,
): Promise<RenshuuWordLookup | null> {
  const base = process.env.RENSHUU_API_URL?.trim() || DEFAULT_BASE_URL;
  const params = new URLSearchParams({
    value: word.term.trim(),
  });
  const body = await fetchJsonWithTimeout<unknown>(
    `${base.replace(/\/+$/, "")}/v1/word/search?${params.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    },
    "Renshuu",
    message => new RenshuuUnavailableError(message),
    REQUEST_TIMEOUT_MS,
  );
  return readRenshuuWordSearch(body, word);
}
