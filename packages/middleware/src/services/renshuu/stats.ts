/**
 * Read-only Renshuu study stats for the LLM-facing daily options: `GET /v1/profile` (vocab questions
 * today, lifetime vocab) and `GET /v1/schedule` (due and new terms per schedule), fetched together.
 * Nothing is written to Renshuu. Parsing is the defensive, shared `readRenshuuProfile` /
 * `readRenshuuSchedules`, so an unreadable body is an error rather than a row of zeroes.
 */

import type { RenshuuProfileStats, RenshuuScheduleStats } from "@sentence-bank/types";

import { readRenshuuProfile, readRenshuuSchedules } from "@sentence-bank/types";
import { fetchJsonWithTimeout } from "@/services/http";
import { RenshuuUnavailableError } from "@/services/renshuu/errors";

const DEFAULT_BASE_URL = "https://api.renshuu.org";
/** Shorter than the lookups': the daily options wait on this. */
const REQUEST_TIMEOUT_MS = 6_000;

/** GET a Renshuu API path with the learner's key. Throws {@link RenshuuUnavailableError} on any failure. */
export async function renshuuGet(path: string, apiKey: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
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
    timeoutMs,
  );
}

/**
 * Fetch the profile and every schedule. Throws {@link RenshuuUnavailableError} on a network,
 * timeout or non-2xx failure (incl. a rejected key), or when either body can't be read.
 */
export async function fetchRenshuuStudyStats(apiKey: string): Promise<{
  profile: RenshuuProfileStats;
  schedules: RenshuuScheduleStats[];
}> {
  const [profileBody, scheduleBody] = await Promise.all([
    renshuuGet("/v1/profile", apiKey),
    renshuuGet("/v1/schedule", apiKey),
  ]);
  const profile = readRenshuuProfile(profileBody);
  const schedules = readRenshuuSchedules(scheduleBody);
  if (!profile) throw new RenshuuUnavailableError("Renshuu's profile had no study counts");
  if (!schedules) throw new RenshuuUnavailableError("Renshuu's schedule list was unreadable");
  return {
    profile,
    schedules,
  };
}
