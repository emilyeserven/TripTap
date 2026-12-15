import type {
  CompactDailyStudyOptions,
  DailyStudyOptions,
  StudyItemFollowUp,
  StudyOptionsInput,
} from "@sentence-bank/types";

import {
  buildDailyStudyOptions,
  calendarDateAt,
  compactDailyStudyOptions,
  normalizeBaseUrl,
  studyItemFollowUp,
} from "@sentence-bank/types";

import { listAnswerSheets } from "@/services/answer-sheets";
import { listAllSections, listBookmarkResources } from "@/services/bookmarks";
import { listGrammarNotes } from "@/services/grammar-notes";
import { listQuestionSheets } from "@/services/question-sheets";
import {
  getBookmarksSettings,
  getLearnerProfile,
  getStartSettings,
  getStudySettings,
} from "@/services/settings";
import { listGoalGrammarPoints, loadGoalActivity } from "@/services/study-plan/goals";
import { loadRenshuuDay } from "@/services/study-plan/renshuu";
import { listWritingPrompts } from "@/services/writing-prompts";
import { getXpSummary, localDateString } from "@/services/xp";

/**
 * Gather everything the Start page's ranker reads — server-side, in one go — and shape it into the
 * LLM-facing daily options with the shared pure {@link buildDailyStudyOptions}. The bookmarks host is
 * best-effort: when it's down the options still come back, minus resource picks, with a signal.
 */

export interface DailyOptionsQuery {
  /** `Date#getTimezoneOffset()` of the caller (New York in winter = 300). */
  tzOffsetMinutes: number;
  /** Override the calendar date (YYYY-MM-DD); defaults to today in the caller's zone. */
  date?: string;
  limit: number;
  /** Used for links when no public base URL is configured (the request's own origin). */
  fallbackBaseUrl: string;
  /** Read Renshuu and record the day's snapshot (default true). The Today page skips it. */
  renshuu?: boolean;
  /** Dry run: don't record the day's snapshot (the call log skips it too). */
  preview?: boolean;
  /** Return the full shape (every item's pre-filled calls and full links) instead of the compact one. */
  verbose?: boolean;
}

/** Either shape of `GET /api/study/daily-options`. */
export type DailyStudyResponse = DailyStudyOptions | CompactDailyStudyOptions;

/** A short link that redirects to an item's full page link (`GET /api/study/go/:id`). */
function goUrl(baseUrl: string, tzOffsetMinutes: number) {
  return (id: string) =>
    `${baseUrl}/api/study/go/${encodeURIComponent(id)}?tzOffsetMinutes=${tzOffsetMinutes}`;
}

/** Run a bookmarks call, returning `fallback` (and noting the failure) if the host is unreachable. */
async function bestEffort<T>(
  run: () => Promise<T>,
  fallback: T,
  failures: string[],
  label: string,
): Promise<T> {
  try {
    return await run();
  } catch (err) {
    failures.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    return fallback;
  }
}

/**
 * Everything the ranker and the goals block read, gathered in one go. Shared by the read
 * (daily-options) and the plan commit, which must resolve option ids against the same pool.
 */
export async function gatherStudyInput(
  query: DailyOptionsQuery,
  now = new Date(),
): Promise<{
  input: StudyOptionsInput;
  failures: string[];
  publicBaseUrlSet: boolean;
}> {
  const failures: string[] = [];
  const [
    summary,
    profile,
    questionSheets,
    answerSheets,
    grammarNotes,
    writingPrompts,
    bookmarksSettings,
    startSettings,
    studySettings,
    resourceList,
    sections,
    goalPoints,
  ] = await Promise.all([
    getXpSummary(7, query.tzOffsetMinutes),
    getLearnerProfile(),
    listQuestionSheets(),
    listAnswerSheets(),
    listGrammarNotes(),
    listWritingPrompts(),
    getBookmarksSettings(),
    getStartSettings(),
    getStudySettings(),
    bestEffort(
      () => listBookmarkResources(),
      {
        resources: [],
        complexityScale: null,
      },
      failures,
      "resources",
    ),
    bestEffort(() => listAllSections(), [], failures, "sections"),
    listGoalGrammarPoints(),
  ]);
  const goalActivity =
    profile.goals.length > 0
      ? await loadGoalActivity(query.tzOffsetMinutes, profile.dayStartHour, summary.dailyAreas)
      : [];

  const baseUrl =
    normalizeBaseUrl(studySettings.publicBaseUrl) || normalizeBaseUrl(query.fallbackBaseUrl);
  const input: StudyOptionsInput = {
    date: query.date ?? calendarDateAt(now, query.tzOffsetMinutes),
    summary,
    profile,
    questionSheets,
    answerSheets,
    grammarNotes,
    writingPrompts,
    areaTags: bookmarksSettings.learningAreaTags,
    materialTypeTags: bookmarksSettings.materialTypeTags,
    sections,
    resources: resourceList.resources,
    resourcesById: Object.fromEntries(resourceList.resources.map(r => [r.id, r])),
    complexityScale: resourceList.complexityScale,
    startSettings,
    baseUrl,
    limit: query.limit,
    now,
    grammarPoints: goalPoints,
    goalActivity,
    learningDay:
      query.date ?? localDateString(now, query.tzOffsetMinutes + profile.dayStartHour * 60),
  };
  return {
    input,
    failures,
    publicBaseUrlSet: Boolean(studySettings.publicBaseUrl),
  };
}

/** The day in the shape the query asks for: compact by default, full with `verbose`. */
export async function getDailyStudyOptions(
  query: DailyOptionsQuery,
  now = new Date(),
): Promise<DailyStudyResponse> {
  const full = await getFullDailyStudyOptions(query, now);
  return query.verbose
    ? full
    : compactDailyStudyOptions(full, goUrl(full.appBaseUrl, query.tzOffsetMinutes));
}

/**
 * One item by id, with its full detail and pre-filled calls (`GET /api/study/items/:id`), or null
 * when nothing today has that id.
 */
export async function getStudyItem(
  query: DailyOptionsQuery,
  id: string,
  now = new Date(),
): Promise<StudyItemFollowUp | null> {
  const { input } = await gatherStudyInput(query, now);
  return studyItemFollowUp(input, id);
}

async function getFullDailyStudyOptions(
  query: DailyOptionsQuery,
  now: Date,
): Promise<DailyStudyOptions> {
  const { input, failures, publicBaseUrlSet } = await gatherStudyInput(query, now);
  const baseUrl = input.baseUrl;
  const renshuu =
    query.renshuu === false
      ? null
      : // Only today's reading is a snapshot: a `date` override plans another day with today's numbers, and
        // a preview is a dry run.
        await loadRenshuuDay(
          input.learningDay ?? input.date,
          input.summary.today.totalXp,
          query.date === undefined && !query.preview,
        );
  const options = buildDailyStudyOptions(
    {
      ...input,
      renshuu: renshuu?.stats ?? null,
      snapshots: renshuu?.snapshots ?? [],
    },
    now,
  );
  options.signals.push(...(renshuu?.signals ?? []));

  if (!publicBaseUrlSet) {
    options.signals = options.signals.filter(s => s.code !== "no-public-base-url");
    options.signals.push({
      code: "no-public-base-url",
      severity: "info",
      message: `No Public base URL is set in Settings, so links use ${baseUrl || "relative paths"}.`,
    });
  }
  if (failures.length > 0) {
    options.signals.push({
      code: "bookmarks-unavailable",
      severity: "warn",
      message: `The bookmarks app didn't answer, so book/video picks are missing (${failures.join("; ")}).`,
    });
  }
  return options;
}
