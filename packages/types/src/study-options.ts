/**
 * The LLM-facing daily study options (`GET /api/study/daily-options`): the Start page's ranked pool,
 * re-shaped for a model that chooses what to show. The API stays the engine (it ranks, filters and
 * explains with structured `reasons`); the LLM is the presenter that narrows the pool. Every item
 * carries an absolute `url` to do it in TripTap, a `directUrl` to open it straight in the app it lives
 * in (Renshuu, Bunpro, a video site…), and `actions` — filled-in example calls — to do it from the
 * chat, so the model never has to search the API surface.
 *
 * Frontend analogy: this is a route loader / backend-for-frontend view model for one page, and the
 * `actions` are the mutations that page would wire up.
 *
 * Pure: the middleware gathers the inputs, this module shapes them, so a test can pin the output.
 */

import type { DailyQuestion, DailyQuestionStep } from "./daily-question.js";
import type { BookmarkResource, BookmarkSectionMatch } from "./index.js";
import type { LearnerGoal } from "./learner-profile.js";
import type { LearningArea } from "./question-sheet.js";
import type { RenshuuDailyStats, StudyDailySnapshot, StudySignal } from "./renshuu-stats.js";
import type { StartRecommendationInput, StartSuggestion } from "./start-plan.js";
import type {
  DailyLineup,
  DailyTask,
  LineupExclusions,
  LineupItem,
  LineupSessionType,
  ScheduledTask,
  StartSettings,
  StartSuggestionKind,
} from "./start.js";
import type { GoalActivity, GoalGrammarPointRef } from "./study-goals.js";

import { resourceLearningAreas, resourceMaterialTypes } from "./bookmark-resource-tags.js";
import { dailyQuestionQueue } from "./daily-question.js";
import { renshuuSignals } from "./renshuu-stats.js";
import { buildStartSuggestions, lowestXpArea, SESSION_TYPE_ROUTES } from "./start-plan.js";
import { GOAL_STREAK_DAYS, goalProgressDays, goalStreakDays } from "./study-goals.js";

/** A ready-to-send API call the LLM can make to act on an item. `body` is a filled-in example. */
export interface StudyAction {
  name: string;
  method: "GET" | "POST" | "PUT" | "PATCH";
  /** Same-origin API path (prefix it with the response's `apiBaseUrl`). */
  path: string;
  body?: Record<string, unknown>;
  /** One line on when to use it and what to change in `body`. */
  note: string;
}

export const STUDY_REASON_CODES = [
  "due",
  "lowest-area",
  "area",
  "basket",
  "favorite",
  "started",
  "content-status",
  "goal",
  "drill",
] as const;

export type StudyReasonCode = (typeof STUDY_REASON_CODES)[number];

/** Why an option was proposed, as data the LLM can weigh (replaces the Start page's prose line). */
export interface StudyReason {
  code: StudyReasonCode;
  detail: string;
}

/** One proposed thing to do today, with everything TripTap knows about what it involves. */
export interface StudyOption {
  /** Same ids as the Start page: `section-…`, `resource-…`, `due-…`, `area-…`, `drill-nudge`, … */
  id: string;
  kind: StartSuggestionKind;
  area: LearningArea | null;
  title: string;
  /** Absolute link to do it in TripTap (relative when no public base URL is configured). */
  url: string;
  /**
   * The item's own link in the app it comes from (a Renshuu or Bunpro lesson, the video, the book's
   * page), skipping TripTap and its `/api/study/go/{id}` redirects. Null when the item has no outside
   * link (it is done in TripTap itself, or its bookmark has no URL): use `url` then.
   */
  directUrl: string | null;
  /** Rough time it takes — a per-kind default until session durations are tracked. */
  estMinutes: number;
  /** 1-based position in the ranked pool (lower = the engine's stronger pick). */
  rank: number;
  reasons: StudyReason[];
  resource: StudyOptionResource | null;
  section: { id: string; label: string; startValue: string | null; endValue: string | null } | null;
  /** Grammar the item is tagged with (sheet grammar terms, or the grammar note it opens). */
  grammar: { id: string; title: string }[];
  sessionType: LineupSessionType | null;
  actions: StudyAction[];
}

/** The bookmark resource behind an option. */
export interface StudyOptionResource {
  id: string;
  title: string;
  url: string | null;
  mediaType: string | null;
  materialTypes: string[];
  learningAreas: LearningArea[];
  complexity: { min: number; max: number } | null;
  contentStatus: string | null;
  progress: { current: number; total: number } | null;
}

/** One committed plan item, with a link and the calls to tick or defer it. */
export interface StudyLineupItem extends LineupItem {
  url: string;
  /**
   * The item's own link in the app it comes from (a Renshuu or Bunpro lesson, the video, the book's
   * page), skipping TripTap and its `/api/study/go/{id}` redirects. Null when the item has no outside
   * link (it is done in TripTap itself, or its bookmark has no URL): use `url` then.
   */
  directUrl: string | null;
  actions: StudyAction[];
}

/** Today's committed plan as the LLM sees it. */
export interface StudyLineup extends Omit<DailyLineup, "items"> {
  items: StudyLineupItem[];
}

/** A grammar point on a goal. `title` is null when the id no longer names a point. */
export interface StudyGoalGrammarPoint {
  id: string;
  title: string | null;
  status: string | null;
  url: string;
}

/** A section of a goal's resource. */
export interface StudyGoalSection {
  id: string;
  label: string;
  completed: boolean;
}

/** A bookmark resource attached to a goal, with completion progress over its attached sections. */
export interface StudyGoalResource {
  /** Pass to `GET /api/study/items/{id}` for this resource's calls (`goal-resource-<resourceId>`). */
  itemId: string;
  resourceId: string;
  /** Null when the bookmarks app is unreachable or the bookmark is gone. */
  title: string | null;
  url: string | null;
  /**
   * Where to continue in the resource's own app: the next unfinished attached section's link, else the
   * bookmark's link. Null when neither has one.
   */
  directUrl: string | null;
  contentStatus: string | null;
  progress: { current: number; total: number } | null;
  /** The attached sections (every section when the goal attaches the whole resource). */
  sections: StudyGoalSection[];
  sectionsDone: number;
  /** The first attached section not yet completed, or null when all are done (or none are known). */
  nextSectionId: string | null;
  actions: StudyAction[];
}

/** One goal, resolved for the LLM. */
export interface StudyGoal extends Omit<LearnerGoal, "resources"> {
  role: "main" | "sub";
  grammarPoints: StudyGoalGrammarPoint[];
  resources: StudyGoalResource[];
  /** Consecutive learning days with progress on this goal. */
  streakDays: number;
  progressToday: boolean;
}

/** A pre-built bundle of options; the LLM can offer one or mix its own. */
export interface StudyPath {
  id: "light-day" | "neglected-area" | "keep-going" | "mixed";
  label: string;
  optionIds: string[];
  estMinutes: number;
}

/** A fixed (non-optional) item for today, such as a daily task or a scheduled task. */
export interface StudyFixedItem {
  id: string;
  title: string;
  done: boolean;
  url: string;
  /**
   * The item's own link in the app it comes from (a Renshuu or Bunpro lesson, the video, the book's
   * page), skipping TripTap and its `/api/study/go/{id}` redirects. Null when the item has no outside
   * link (it is done in TripTap itself, or its bookmark has no URL): use `url` then.
   */
  directUrl: string | null;
  actions: StudyAction[];
}

export interface StudyQuestionOfTheDay {
  questionSheetId: string;
  questionSheetTitle: string;
  /** The working attempt the answer goes into; null when the first answer will start one. */
  answerSheetId: string | null;
  slotId: string;
  context: DailyQuestionStep[];
  label: string;
  text: string | null;
  choices: string[] | null;
  /** Questions left in the queue after this one. */
  remaining: number;
  url: string;
  actions: StudyAction[];
}

/** The `GET /api/study/daily-options` response. */
export interface DailyStudyOptions {
  /** `full` here; the default response is the compact shape (`study-options-compact.ts`). */
  detail: "full";
  /** Calendar date (YYYY-MM-DD) in the caller's time zone; the lineup is keyed by it. */
  date: string;
  generatedAt: string;
  /** Prefix for every `actions[].path`, and the base of every `url`. Empty when unconfigured. */
  apiBaseUrl: string;
  appBaseUrl: string;
  status: {
    todayXp: number;
    dailyXpGoal: number | null;
    streak: number | null;
    areaXp: { area: LearningArea; xp: number }[];
    lowestArea: LearningArea | null;
  };
  /** The learner's goals, first = main. Separate from `options` on purpose: the LLM does the matching. */
  goals: {
    main: StudyGoal | null;
    subs: StudyGoal[];
    /** Calls for changing goals: set the whole list, advance, look up grammar points. */
    actions: StudyAction[];
  };
  goalStatus: {
    /** True when no goal is set: the LLM should suggest setting one. */
    noGoal: boolean;
    /** Consecutive learning days with progress on the main goal (today counts once it has some). */
    streakDays: number;
    /** True at {@link GOAL_STREAK_DAYS} or more: suggest finishing the main goal and moving on. */
    streakReached: boolean;
    /** Whether the main goal has progress today. */
    progressToday: boolean;
    /** The sub goal that would become main on advancing, or null when none is queued. */
    next: { id: string; title: string } | null;
  };
  /** Shown regardless of what the LLM picks. */
  fixed: {
    dueSheets: StudyOption[];
    questionOfTheDay: StudyQuestionOfTheDay | null;
    dailyTasks: StudyFixedItem[];
    scheduledToday: StudyFixedItem[];
    carriedOver: StudyFixedItem[];
  };
  /** The ranked pool (top `limit`), excluding due sheets (those are in `fixed`). */
  options: StudyOption[];
  paths: StudyPath[];
  /** What's already committed for today (empty when nothing is), each item with a link and its actions. */
  lineup: StudyLineup;
  /**
   * Renshuu's numbers for today: vocab questions against the daily target and due reviews per
   * schedule. Null when no Renshuu key is set or Renshuu didn't answer (a signal says which).
   */
  renshuu: RenshuuDailyStats | null;
  /** Machine-readable notes the LLM should mention (e.g. no goal set). */
  signals: StudySignal[];
}

/** Everything {@link buildDailyStudyOptions} reads: the ranker's input plus the day's settings. */
export interface StudyOptionsInput extends Omit<
  StartRecommendationInput,
  "exclusions" | "favoriteResourceIds"
> {
  /** Calendar date (YYYY-MM-DD) in the caller's time zone. */
  date: string;
  startSettings: StartSettings;
  /** Public base URL (no trailing slash) or "" for relative links. */
  baseUrl: string;
  /** How many ranked options to return. */
  limit: number;
  /** Grammar points, for resolving goals' `grammarPointIds` (and their tags, for progress). */
  grammarPoints?: GoalGrammarPointRef[];
  /** Logged actions, for goal progress and the streak. */
  goalActivity?: GoalActivity[];
  /** Today's learning day (honouring the day-start hour) for goal progress; defaults to `date`. */
  learningDay?: string;
  /** Renshuu's numbers for today, or null/absent when unavailable. */
  renshuu?: RenshuuDailyStats | null;
  /** The daily snapshot history (today's row included), for the Renshuu trend signals. */
  snapshots?: StudyDailySnapshot[];
}

/** Rough per-activity minutes, keyed by the suggestion's link target. A guess until durations are tracked. */
const EST_MINUTES: Record<string, number> = {
  "/exercises/$id": 20,
  "/reading-sessions/new": 20,
  "/listening-sessions/new": 15,
  "/shadowing-sessions/new": 10,
  "/writing-prompts/$id": 15,
  "/my-writing": 15,
  "/grammar/$id": 10,
  "/grammar": 10,
  "/practice": 10,
  "/drill-log/new": 10,
};

const DEFAULT_MINUTES = 10;

/**
 * Encode one search value the way TanStack Router's default `stringifySearch` does: a string that
 * itself parses as JSON (`"3"`, `"true"`, a JSON-encoded section ref) is JSON-quoted so the router
 * reads it back as that string instead of the parsed value.
 */
function encodeSearchValue(value: string): string {
  try {
    JSON.parse(value);
    return JSON.stringify(value);
  } catch {
    return value;
  }
}

/** Build a TripTap page link from a router target (`/x/$id`), its params, and its search. */
export function studyUrl(
  baseUrl: string,
  to: string,
  params?: Record<string, string>,
  search?: Record<string, string>,
): string {
  const path = to.replace(/\$([A-Za-z]+)/g, (_, key: string) =>
    encodeURIComponent(params?.[key] ?? ""),
  );
  const query = new URLSearchParams(
    Object.entries(search ?? {}).map(([key, value]) => [key, encodeSearchValue(value)]),
  ).toString();
  return `${baseUrl}${path}${query ? `?${query}` : ""}`;
}

/** The lineup session type a link target belongs to, if any. */
export function sessionTypeFor(to: string): LineupSessionType | null {
  for (const [type, routes] of Object.entries(SESSION_TYPE_ROUTES) as [
    LineupSessionType,
    string[],
  ][]) {
    if (routes.includes(to)) return type;
  }
  return null;
}

/** Shared lookups computed once per build. */
interface Context {
  input: StudyOptionsInput;
  lowest: LearningArea | null;
  favoriteIds: Set<string>;
  sectionsById: Map<string, BookmarkSectionMatch>;
  sectionsByBookmark: Map<string, BookmarkSectionMatch[]>;
}

function contextFor(input: StudyOptionsInput): Context {
  const sectionsById = new Map<string, BookmarkSectionMatch>();
  const sectionsByBookmark = new Map<string, BookmarkSectionMatch[]>();
  for (const match of input.sections ?? []) {
    sectionsById.set(match.section.id, match);
    sectionsByBookmark.set(match.bookmarkId, [
      ...(sectionsByBookmark.get(match.bookmarkId) ?? []),
      match,
    ]);
  }
  return {
    input,
    lowest: lowestXpArea(input.summary, currentLineup(input).exclusions.learningAreas),
    favoriteIds: new Set(input.startSettings.favoriteResourceIds),
    sectionsById,
    sectionsByBookmark,
  };
}

/** An absolute http(s) link, or null (bookmark fields can hold blanks or relative paths). */
function externalLink(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

/** What {@link resolveDirectUrl} can go on: the item's bookmark and section, its exercise, or its link search. */
interface DirectUrlRef {
  resourceId?: string;
  sectionId?: string;
  questionSheetId?: string;
  search?: Record<string, string>;
}

/**
 * The item's link in its own app, most specific first: the section's own link (a Renshuu or Bunpro
 * lesson page; a `url`-type section's position is its link), then the bookmark's link, then the
 * exercise's textbook bookmark. Null when the item lives only in TripTap.
 */
function resolveDirectUrl(ctx: Context, ref: DirectUrlRef): string | null {
  const match = ref.sectionId ? ctx.sectionsById.get(ref.sectionId) : undefined;
  const section = match?.section;
  const sheet = ref.questionSheetId
    ? (ctx.input.questionSheets ?? []).find(q => q.id === ref.questionSheetId)
    : undefined;
  const candidates = [
    section?.url,
    section?.type === "url" ? section.startValue : null,
    ref.resourceId ? ctx.input.resourcesById?.[ref.resourceId]?.url : null,
    match?.bookmarkUrl,
    ref.search?.bookmarkUrl,
    sheet?.bookmarkUrl,
  ];
  for (const candidate of candidates) {
    const link = externalLink(candidate);
    if (link) return link;
  }
  return null;
}

/** {@link DirectUrlRef} for a suggestion or lineup item (a due sheet's exercise is its `id` param). */
function suggestionRef(
  s: Pick<StartSuggestion, "to" | "params" | "search" | "resourceId" | "sectionId">,
): DirectUrlRef {
  return {
    resourceId: s.resourceId,
    sectionId: s.sectionId,
    search: s.search,
    questionSheetId: s.to === "/exercises/$id" ? s.params?.id : undefined,
  };
}

/** The stored lineup when it's today's; otherwise an empty one for `date`. */
function currentLineup(input: StudyOptionsInput): DailyLineup {
  const stored = input.startSettings.lineup;
  if (stored && stored.date === input.date) return stored;
  return {
    date: input.date,
    items: [],
    exclusions: {
      mediaTypes: [],
      sessionTypes: [],
      learningAreas: [],
      complexityMin: null,
      complexityMax: null,
    },
  };
}

/** Structured reasons for a resource-backed pick, mirroring the ranker's tie-break order. */
function resourceReasons(
  ctx: Context,
  resource: BookmarkResource,
  area: LearningArea | null,
): StudyReason[] {
  const reasons: StudyReason[] = [];
  if (area && area === ctx.lowest) {
    reasons.push({
      code: "lowest-area",
      detail: `${area} is your lowest-XP area.`,
    });
  } else if (area) {
    reasons.push({
      code: "area",
      detail: `Practices ${area}.`,
    });
  }
  if (ctx.favoriteIds.has(resource.id)) {
    reasons.push({
      code: "basket",
      detail: "In your basket.",
    });
  } else if (resource.favorite) {
    reasons.push({
      code: "favorite",
      detail: "Favorited in the bookmarks app.",
    });
  }
  const sections = ctx.sectionsByBookmark.get(resource.id) ?? [];
  if ((resource.progress?.current ?? 0) > 0 || sections.some(s => s.section.completed)) {
    reasons.push({
      code: "started",
      detail: resource.progress
        ? `Already started (${resource.progress.label}).`
        : "Already started.",
    });
  }
  if (resource.contentStatus) {
    reasons.push({
      code: "content-status",
      detail: `Content Status: ${resource.contentStatus}.`,
    });
  }
  return reasons;
}

/** Structured reasons for one suggestion. */
function reasonsFor(
  ctx: Context,
  s: StartSuggestion,
  resource: BookmarkResource | undefined,
): StudyReason[] {
  if (s.kind === "due-sheet") {
    return [
      {
        code: "due",
        detail: s.description ?? "Due soon.",
      },
    ];
  }
  if (s.kind === "starred-grammar") {
    return [
      {
        code: "basket",
        detail: "This grammar point is in your basket.",
      },
    ];
  }
  if (s.kind === "goal") {
    return [
      {
        code: "goal",
        detail: s.description ?? "Part of a goal.",
      },
    ];
  }
  if (s.id === "drill-nudge") {
    return [
      {
        code: "drill",
        detail: "Short, targeted reps on what you get wrong.",
      },
    ];
  }
  if (resource) return resourceReasons(ctx, resource, s.area);
  if (s.area && s.area === ctx.lowest) {
    return [
      {
        code: "lowest-area",
        detail: `${s.area} is your lowest-XP area.`,
      },
    ];
  }
  return s.area
    ? [
        {
          code: "area",
          detail: `Some ${s.area} practice.`,
        },
      ]
    : [];
}

function resourceView(ctx: Context, resource: BookmarkResource): StudyOptionResource {
  return {
    id: resource.id,
    title: resource.title,
    url: resource.url,
    mediaType: resource.mediaType,
    materialTypes: resourceMaterialTypes(resource.tagIds, ctx.input.materialTypeTags ?? {}),
    learningAreas: resourceLearningAreas(resource.tagIds, ctx.input.areaTags ?? {}),
    complexity: resource.complexity,
    contentStatus: resource.contentStatus,
    progress: resource.progress
      ? {
          current: resource.progress.current,
          total: resource.progress.total,
        }
      : null,
  };
}

/** Grammar the suggestion is about: a due sheet's grammar terms, or the grammar note it opens. */
function grammarFor(ctx: Context, s: StartSuggestion): StudyOption["grammar"] {
  if (s.kind === "due-sheet" && s.params?.id) {
    const sheet = (ctx.input.questionSheets ?? []).find(q => q.id === s.params?.id);
    return (sheet?.grammarTerms ?? []).map(term => ({
      id: term.id,
      title: term.name,
    }));
  }
  if (s.to === "/grammar/$id" && s.params?.id) {
    const note = (ctx.input.grammarNotes ?? []).find(n => n.id === s.params?.id);
    return note
      ? [
          {
            id: note.id,
            title: note.title,
          },
        ]
      : [];
  }
  return [];
}

/** Example log-session body for a bookmark-backed session route. */
function sessionBody(
  ctx: Context,
  s: StartSuggestion,
  extra: Record<string, unknown>,
): Record<string, unknown> {
  const section = s.sectionId ? ctx.sectionsById.get(s.sectionId)?.section : undefined;
  return {
    date: ctx.input.date,
    language: "ja",
    ...(s.search?.bookmarkId
      ? {
          bookmarkId: s.search.bookmarkId,
          bookmarkTitle: s.search.bookmarkTitle,
          bookmarkUrl: s.search.bookmarkUrl ?? null,
        }
      : {}),
    ...(section
      ? {
          section: {
            id: section.id,
            label: section.label,
            type: section.type,
            startValue: section.startValue,
            endValue: section.endValue,
          },
        }
      : {}),
    ...(s.area
      ? {
          learningArea: s.area,
        }
      : {}),
    ...extra,
  };
}

/** Write-back to the bookmarks app for a resource pick: finish the section, set Content Status. */
function bookmarkActions(s: StartSuggestion): StudyAction[] {
  if (!s.resourceId) return [];
  const id = encodeURIComponent(s.resourceId);
  const actions: StudyAction[] = [
    {
      name: "readingState",
      method: "GET",
      path: `/api/bookmarks/${id}/reading`,
      note: "Sections (with ids), the next unread one, progress and Content Status options for this resource.",
    },
  ];
  if (s.sectionId) {
    actions.push({
      name: "markSectionDone",
      method: "PATCH",
      path: `/api/bookmarks/${id}/sections/${encodeURIComponent(s.sectionId)}`,
      body: {
        completed: true,
      },
      note: "After the learner finishes this section. Completing a chapter completes its parts.",
    });
  }
  actions.push(
    {
      name: "markSectionsDoneUpTo",
      method: "PATCH",
      path: `/api/bookmarks/${id}/sections`,
      body: {
        upTo: s.sectionId ?? "<section id from readingState>",
      },
      note: "When they read several sections: everything through `upTo` is marked done. Or send { ids: [...] }.",
    },
    {
      name: "setContentStatus",
      method: "PUT",
      path: `/api/bookmarks/${id}/choices/content-status`,
      body: {
        values: ["reading"],
      },
      note: 'Option label or slug; readingState lists the valid options. e.g. "finished" when they complete it.',
    },
  );
  return actions;
}

/** The calls the LLM can make to act on one suggestion from the chat. */
function actionsFor(ctx: Context, s: StartSuggestion): StudyAction[] {
  switch (s.to) {
    case "/reading-sessions/new":
      return [
        {
          name: "logSession",
          method: "POST",
          path: "/api/reading-sessions",
          body: sessionBody(ctx, s, {
            title: s.search?.title ?? s.title,
            mode: "summary",
            summary: "<what they read, in their words>",
            timeSpentMinutes: 20,
            wordNotes: [],
          }),
          note: "Log what they read. Then markSectionDone. Words they looked up go to POST /api/vocab/offer (it skips blocked and known words).",
        },
        ...bookmarkActions(s),
      ];
    case "/listening-sessions/new":
      return [
        {
          name: "logSession",
          method: "POST",
          path: "/api/listening-sessions",
          body: sessionBody(ctx, s, {
            title: s.search?.bookmarkTitle ?? s.title,
            durationMinutes: 15,
          }),
          note: "Log the listening from their description or a screenshot.",
        },
        ...bookmarkActions(s),
      ];
    case "/shadowing-sessions/new":
      return [
        {
          name: "logSession",
          method: "POST",
          path: "/api/shadowing-sessions",
          body: sessionBody(ctx, s, {
            title: s.search?.bookmarkTitle ?? s.title,
            completedLoops: 3,
          }),
          note: "Log the shadowing session.",
        },
        ...bookmarkActions(s),
      ];
    case "/drill-log/new":
      return [
        {
          name: "logSession",
          method: "POST",
          path: "/api/drill-sessions",
          body: {
            date: ctx.input.date,
            title: s.title,
            questions: 20,
            mistakes: [
              {
                id: "m1",
                prompt: "<the question as shown>",
                correctAnswer: "<the right answer>",
                reasons: [
                  {
                    categoryId: "<id from GET /api/drill-reason-categories>",
                  },
                ],
              },
            ],
          },
          note: "Drills take mistake reasons only (no corrections). Read mistakes from screenshots; reason ids come from GET /api/drill-reason-categories.",
        },
      ];
    case "/writing-prompts/$id": {
      const prompt = (ctx.input.writingPrompts ?? []).find(p => p.id === s.params?.id);
      return [
        {
          name: "saveWriting",
          method: "POST",
          path: "/api/writings",
          body: {
            date: ctx.input.date,
            language: "ja",
            text: "<what they wrote>",
            promptTitle: prompt?.title ?? null,
            promptText: prompt?.text ?? null,
          },
          note: "Save what they wrote in the chat, with the prompt snapshotted. Corrections can be added later.",
        },
      ];
    }
    case "/my-writing":
      return [
        {
          name: "saveWriting",
          method: "POST",
          path: "/api/writings",
          body: {
            date: ctx.input.date,
            language: "ja",
            text: "<what they wrote>",
          },
          note: "Save free writing from the chat.",
        },
      ];
    case "/exercises/$id":
      return [
        {
          name: "getSlots",
          method: "GET",
          path: `/api/study/sheets/${encodeURIComponent(s.params?.id ?? "")}/slots`,
          note: "Every answerable slot (id, label, text, choices) with the working attempt's current answer. Walk through them.",
        },
        {
          name: "answerSlot",
          method: "POST",
          path: "/api/study/answer",
          body: {
            questionSheetId: s.params?.id ?? "",
            slotId: "<slot id from getSlots>",
            value: "<their answer>",
          },
          note: "One call per answered slot. Add feedback { correct, correction, … } only when they asked you to check it.",
        },
        {
          name: "getSheet",
          method: "GET",
          path: `/api/question-sheets/${encodeURIComponent(s.params?.id ?? "")}`,
          note: "The full sheet (parts, questions, choices) to walk through with them.",
        },
        {
          name: "listAttempts",
          method: "GET",
          path: `/api/answer-sheets?questionSheetId=${encodeURIComponent(s.params?.id ?? "")}`,
          note: "Existing answer sheets; continue the newest unfinished one with PATCH /api/answer-sheets/:id.",
        },
      ];
    default:
      return [];
  }
}

/** The resource and section an item points at, in full. */
function itemTarget(
  ctx: Context,
  s: Pick<StartSuggestion, "resourceId" | "sectionId">,
): Pick<StudyOption, "resource" | "section"> {
  const resource = s.resourceId ? ctx.input.resourcesById?.[s.resourceId] : undefined;
  const section = s.sectionId ? ctx.sectionsById.get(s.sectionId)?.section : undefined;
  return {
    resource: resource ? resourceView(ctx, resource) : null,
    section: section
      ? {
          id: section.id,
          label: section.label,
          startValue: section.startValue,
          endValue: section.endValue,
        }
      : null,
  };
}

function toOption(ctx: Context, s: StartSuggestion, rank: number): StudyOption {
  const resource = s.resourceId ? ctx.input.resourcesById?.[s.resourceId] : undefined;
  return {
    id: s.id,
    kind: s.kind,
    area: s.area,
    title: s.title,
    url: studyUrl(ctx.input.baseUrl, s.to, s.params, s.search),
    directUrl: resolveDirectUrl(ctx, suggestionRef(s)),
    estMinutes: EST_MINUTES[s.to] ?? DEFAULT_MINUTES,
    rank,
    reasons: reasonsFor(ctx, s, resource),
    ...itemTarget(ctx, s),
    grammar: grammarFor(ctx, s),
    sessionType: sessionTypeFor(s.to),
    actions: [addToPlanAction(s.id), ...actionsFor(ctx, s)],
  };
}

/** Lock an option (or a carried-over item) into today's plan. */
function addToPlanAction(id: string): StudyAction {
  return {
    name: "addToPlan",
    method: "POST",
    path: "/api/study/plan",
    body: {
      optionIds: [id],
    },
    note: "Once the learner picks it. Send several ids at once, in plan order, to commit the whole plan.",
  };
}

/** The day after `date` (YYYY-MM-DD). */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Tick off, and (unless it recurs) defer, one plan item by id. */
function planItemActions(ctx: Context, id: string, canDefer: boolean): StudyAction[] {
  const path = `/api/study/plan/items/${encodeURIComponent(id)}`;
  const actions: StudyAction[] = [
    {
      name: "markDone",
      method: "PATCH",
      path,
      body: {
        done: true,
      },
      note: "When they did it (or their screenshot shows it). { done: false } unticks.",
    },
  ];
  if (canDefer) {
    actions.push({
      name: "notToday",
      method: "PATCH",
      path,
      body: {
        deferTo: nextDay(ctx.input.date),
      },
      note: '"Not today": moves it to that day (any later YYYY-MM-DD). It comes back as carried over.',
    });
  }
  return actions;
}

/** Pre-built bundles. Each is a suggestion the LLM may offer as-is, mix, or ignore. */
export function buildStudyPaths(options: StudyOption[], fixedMinutes: number): StudyPath[] {
  const total = (ids: StudyOption[]) =>
    fixedMinutes + ids.reduce((sum, o) => sum + o.estMinutes, 0);
  const paths: StudyPath[] = [
    {
      id: "light-day",
      label: "Light day: just the fixed items",
      optionIds: [],
      estMinutes: fixedMinutes,
    },
  ];
  const neglected = options.filter(o => o.reasons.some(r => r.code === "lowest-area")).slice(0, 2);
  if (neglected.length > 0) {
    paths.push({
      id: "neglected-area",
      label: `Neglected area: ${neglected[0].area ?? "your lowest area"}`,
      optionIds: neglected.map(o => o.id),
      estMinutes: total(neglected),
    });
  }
  const started = options.filter(o => o.reasons.some(r => r.code === "started")).slice(0, 2);
  if (started.length > 0) {
    paths.push({
      id: "keep-going",
      label: "Keep going with what you've started",
      optionIds: started.map(o => o.id),
      estMinutes: total(started),
    });
  }
  const seenAreas = new Set<string>();
  const mixed = options
    .filter(o => {
      if (!o.area || seenAreas.has(o.area)) return false;
      seenAreas.add(o.area);
      return true;
    })
    .slice(0, 3);
  if (mixed.length > 1) {
    paths.push({
      id: "mixed",
      label: "Mixed: one pick from each of a few areas",
      optionIds: mixed.map(o => o.id),
      estMinutes: total(mixed),
    });
  }
  return paths;
}

function questionOfTheDay(ctx: Context, queue: DailyQuestion[]): StudyQuestionOfTheDay | null {
  const q = queue[0];
  if (!q) return null;
  return {
    questionSheetId: q.sheet.id,
    questionSheetTitle: q.sheet.title,
    answerSheetId: q.answerSheet?.id ?? null,
    slotId: q.slotId,
    context: q.context,
    label: q.label,
    text: q.text,
    choices: q.choices,
    remaining: queue.length - 1,
    url: studyUrl(ctx.input.baseUrl, "/"),
    actions: [
      {
        name: "answer",
        method: "POST",
        path: "/api/study/answer",
        body: {
          questionSheetId: q.sheet.id,
          slotId: q.slotId,
          value: "<their answer>",
        },
        note: "Saves the answer into the sheet's working attempt (starting one if needed).",
      },
      {
        name: "answerWithCorrection",
        method: "POST",
        path: "/api/study/answer",
        body: {
          questionSheetId: q.sheet.id,
          slotId: q.slotId,
          value: "<their answer>",
          feedback: {
            correct: false,
            correction: "<the corrected answer>",
            reasoning: "<why>",
          },
        },
        note: "Only when they ask for feedback. Stored as the answer's correction for the usual review.",
      },
    ],
  };
}

function fixedFromLineupItem(
  ctx: Context,
  item: LineupItem,
  actions: StudyAction[] = [],
): StudyFixedItem {
  return {
    id: item.id,
    title: item.title,
    done: item.done,
    url: studyUrl(ctx.input.baseUrl, item.to, item.params, item.search),
    directUrl: resolveDirectUrl(ctx, suggestionRef(item)),
    actions,
  };
}

function dailyTaskItem(ctx: Context, task: DailyTask, doneIds: Set<string>): StudyFixedItem {
  const resource = ctx.input.resourcesById?.[task.resourceId];
  return {
    id: task.id,
    title: task.label ?? resource?.title ?? task.resourceTitle,
    done: doneIds.has(task.id),
    url: studyUrl(ctx.input.baseUrl, "/"),
    directUrl: resolveDirectUrl(ctx, {
      resourceId: task.resourceId,
    }),
    actions: [
      ...planItemActions(ctx, task.id, false),
      ...bookmarkActions({
        id: task.id,
        kind: "area",
        area: task.area,
        title: task.resourceTitle,
        description: null,
        to: "/reading-sessions/new",
        resourceId: task.resourceId,
      }),
    ],
  };
}

function scheduledItem(ctx: Context, task: ScheduledTask): StudyFixedItem {
  const target = task.target;
  const title =
    task.label ??
    (target.kind === "resource" ? target.resourceTitle : target.title) ??
    "Scheduled task";
  const url =
    target.kind === "resource"
      ? studyUrl(ctx.input.baseUrl, "/")
      : target.kind === "question-sheet"
        ? studyUrl(ctx.input.baseUrl, "/exercises/$id", {
            id: target.questionSheetId,
          })
        : studyUrl(ctx.input.baseUrl, "/attempts/$id", {
            id: target.answerSheetId,
          });
  return {
    id: task.id,
    title,
    done: task.done,
    url,
    directUrl: resolveDirectUrl(
      ctx,
      target.kind === "resource"
        ? {
            resourceId: target.resourceId,
            sectionId: target.section?.id,
          }
        : target.kind === "question-sheet"
          ? {
              questionSheetId: target.questionSheetId,
            }
          : {},
    ),
    actions: [
      ...planItemActions(ctx, task.id, true),
      ...(target.kind === "resource" && target.section
        ? bookmarkActions({
            id: task.id,
            kind: "area",
            area: null,
            title,
            description: null,
            to: "/reading-sessions/new",
            resourceId: target.resourceId,
            sectionId: target.section.id,
          })
        : []),
    ],
  };
}

function goalResource(ctx: Context, ref: LearnerGoal["resources"][number]): StudyGoalResource {
  const resource = ctx.input.resourcesById?.[ref.resourceId];
  const all = ctx.sectionsByBookmark.get(ref.resourceId) ?? [];
  const attached =
    ref.sectionIds.length > 0
      ? ref.sectionIds.map(id => all.find(m => m.section.id === id)).filter(m => m !== undefined)
      : all;
  const sections = attached.map(m => ({
    id: m.section.id,
    label: m.section.label,
    completed: m.section.completed === true,
  }));
  const next = sections.find(sec => !sec.completed);
  return {
    itemId: `goal-resource-${ref.resourceId}`,
    resourceId: ref.resourceId,
    title: resource?.title ?? all[0]?.bookmarkTitle ?? null,
    url: resource?.url ?? all[0]?.bookmarkUrl ?? null,
    directUrl:
      resolveDirectUrl(ctx, {
        resourceId: ref.resourceId,
        sectionId: next?.id,
      }) ?? externalLink(all[0]?.bookmarkUrl),
    contentStatus: resource?.contentStatus ?? null,
    progress: resource?.progress
      ? {
          current: resource.progress.current,
          total: resource.progress.total,
        }
      : null,
    sections,
    sectionsDone: sections.filter(sec => sec.completed).length,
    nextSectionId: next?.id ?? null,
    actions: bookmarkActions({
      id: `goal-resource-${ref.resourceId}`,
      kind: "area",
      area: null,
      title: resource?.title ?? "",
      description: null,
      to: "/reading-sessions/new",
      resourceId: ref.resourceId,
      ...(next
        ? {
            sectionId: next.id,
          }
        : {}),
    }),
  };
}

function studyGoal(ctx: Context, goal: LearnerGoal, role: StudyGoal["role"]): StudyGoal {
  const points = ctx.input.grammarPoints ?? [];
  const pointsById = new Map(points.map(p => [p.id, p]));
  const days = goalProgressDays(goal, points, ctx.input.goalActivity ?? []);
  return {
    ...goal,
    role,
    grammarPoints: goal.grammarPointIds.map(id => {
      const point = pointsById.get(id);
      return {
        id,
        title: point?.title ?? null,
        status: point?.status ?? null,
        url: studyUrl(ctx.input.baseUrl, "/grammar/$id", {
          id,
        }),
      };
    }),
    resources: goal.resources.map(ref => goalResource(ctx, ref)),
    streakDays: goalStreakDays(days, ctx.input.learningDay ?? ctx.input.date),
    progressToday: days.has(ctx.input.learningDay ?? ctx.input.date),
  };
}

function goalActions(goals: LearnerGoal[]): StudyAction[] {
  return [
    {
      name: "setGoals",
      method: "PUT",
      path: "/api/study/goals",
      body: {
        goals:
          goals.length > 0
            ? goals.map(g => ({
                id: g.id,
                title: g.title,
                notes: g.notes,
                learningAreas: g.learningAreas,
                grammarPointIds: g.grammarPointIds,
                resources: g.resources,
              }))
            : [
                {
                  title: "Finish Genki II chapter 15",
                  learningAreas: ["Grammar"],
                  grammarPointIds: ["<id from searchGrammarPoints>"],
                  resources: [
                    {
                      resourceId: "<bookmark id>",
                      sectionIds: ["<section id from readingState>"],
                    },
                  ],
                },
              ],
      },
      note:
        "Replaces the whole ordered list (first = main, at most 3). Keep ids to keep a goal; omit id for a new one. " +
        "Confirm with the learner first. Returns the refreshed daily options.",
    },
    {
      name: "advanceGoal",
      method: "POST",
      path: "/api/study/goals/advance",
      note: "Only when the learner agrees the main goal is done: archives it and promotes the next. Returns the refreshed daily options.",
    },
    {
      name: "searchGrammarPoints",
      method: "GET",
      path: "/api/grammar-points?status=settled&q=<words or pattern>",
      note: "Find grammar point ids for a goal. q matches title, summary and constructions.",
    },
  ];
}

function goalsBlock(
  ctx: Context,
  goals: LearnerGoal[],
): Pick<DailyStudyOptions, "goals" | "goalStatus"> {
  const resolved = goals.map((goal, i) => studyGoal(ctx, goal, i === 0 ? "main" : "sub"));
  const main = resolved[0] ?? null;
  const streakDays = main?.streakDays ?? 0;
  const next = goals[1];
  return {
    goals: {
      main,
      subs: resolved.slice(1),
      actions: goalActions(goals),
    },
    goalStatus: {
      noGoal: goals.length === 0,
      streakDays,
      streakReached: streakDays >= GOAL_STREAK_DAYS,
      progressToday: main?.progressToday ?? false,
      next: next
        ? {
            id: next.id,
            title: next.title,
          }
        : null,
    },
  };
}

/**
 * The whole ranked pool (due sheets included) that option ids refer to, built with `exclusions`
 * (default: today's). `POST /api/study/plan` resolves ids against this, so it must rank exactly like
 * {@link buildDailyStudyOptions}.
 */
export function planPool(
  input: StudyOptionsInput,
  exclusions?: LineupExclusions,
): StartSuggestion[] {
  return buildStartSuggestions({
    ...input,
    exclusions: exclusions ?? currentLineup(input).exclusions,
    favoriteResourceIds: input.startSettings.favoriteResourceIds,
  });
}

/** Build the whole LLM-facing day from already-gathered inputs. */
export function buildDailyStudyOptions(input: StudyOptionsInput, now: Date): DailyStudyOptions {
  const ctx = contextFor(input);
  const lineup = currentLineup(input);
  const suggestions = planPool(input, lineup.exclusions);
  const all = suggestions.map((s, i) => toOption(ctx, s, i + 1));
  const dueSheets = all.filter(o => o.kind === "due-sheet");
  const options = all.filter(o => o.kind !== "due-sheet").slice(0, input.limit);

  const settings = input.startSettings;
  const doneIds = new Set(
    settings.dailyTaskDone?.date === input.date ? settings.dailyTaskDone.doneIds : [],
  );
  const queue = dailyQuestionQueue(input.questionSheets ?? [], input.answerSheets ?? []);
  const fixed: DailyStudyOptions["fixed"] = {
    dueSheets,
    questionOfTheDay: questionOfTheDay(ctx, queue),
    dailyTasks: settings.dailyTasks.map(task => dailyTaskItem(ctx, task, doneIds)),
    scheduledToday: settings.scheduledTasks
      .filter(t => t.date === input.date)
      .map(t => scheduledItem(ctx, t)),
    carriedOver: settings.deferred
      .filter(d => d.deferredTo <= input.date)
      .map(d =>
        fixedFromLineupItem(ctx, d, [addToPlanAction(d.id), ...planItemActions(ctx, d.id, true)]),
      ),
  };
  const fixedMinutes =
    dueSheets.reduce((sum, o) => sum + o.estMinutes, 0) +
    (fixed.questionOfTheDay ? 3 : 0) +
    fixed.dailyTasks.filter(t => !t.done).length * DEFAULT_MINUTES +
    fixed.scheduledToday.filter(t => !t.done).length * DEFAULT_MINUTES;

  const goals = input.profile?.goals ?? [];
  const signals: DailyStudyOptions["signals"] = [];
  if (goals.length === 0) {
    signals.push({
      code: "no-goal",
      severity: "warn",
      message: "No goal is set. Suggest setting one.",
    });
  }
  const goalBlock = goalsBlock(ctx, goals);
  if (goalBlock.goalStatus.streakReached) {
    signals.push({
      code: "goal-streak",
      severity: "info",
      message:
        `${goalBlock.goalStatus.streakDays} days in a row on "${goals[0].title}". Ask whether it's done; ` +
        (goalBlock.goalStatus.next
          ? `advancing would make "${goalBlock.goalStatus.next.title}" the main goal.`
          : "no sub goal is queued, so suggest setting the next one."),
    });
  }
  if (input.renshuu) {
    signals.push(
      ...renshuuSignals(input.renshuu, input.snapshots ?? [], input.learningDay ?? input.date),
    );
  }
  if (input.baseUrl === "") {
    signals.push({
      code: "no-public-base-url",
      severity: "info",
      message:
        "Links are relative: set the Public base URL in TripTap Settings to make them clickable.",
    });
  }

  return {
    detail: "full",
    date: input.date,
    generatedAt: now.toISOString(),
    apiBaseUrl: input.baseUrl,
    appBaseUrl: input.baseUrl,
    status: {
      todayXp: input.summary.today.totalXp,
      dailyXpGoal: input.profile?.dailyXpGoal ?? null,
      streak: input.summary.streak?.current ?? null,
      areaXp: input.summary.areas.map(a => ({
        area: a.area,
        xp: a.xp,
      })),
      lowestArea: ctx.lowest,
    },
    ...goalBlock,
    fixed,
    options,
    paths: buildStudyPaths(options, fixedMinutes),
    lineup: {
      ...lineup,
      items: lineup.items.map(item => ({
        ...item,
        url: studyUrl(input.baseUrl, item.to, item.params, item.search),
        directUrl: resolveDirectUrl(ctx, suggestionRef(item)),
        actions: planItemActions(ctx, item.id, true),
      })),
    },
    renshuu: input.renshuu ?? null,
    signals,
  };
}

/** Where {@link studyItemFollowUp} found an id. */
export type StudyItemSource =
  | "lineup"
  | "carried-over"
  | "option"
  | "daily-task"
  | "scheduled"
  | "goal-resource";

/** `GET /api/study/items/{id}`: one item with everything needed to act on it. */
export interface StudyItemFollowUp {
  id: string;
  source: StudyItemSource;
  title: string;
  /** The full TripTap link (or the resource's own link, for a goal resource). */
  url: string | null;
  /**
   * The item's own link in the app it comes from (a Renshuu or Bunpro lesson, the video, the book's
   * page), skipping TripTap and its `/api/study/go/{id}` redirects. Null when the item has no outside
   * link (it is done in TripTap itself, or its bookmark has no URL): use `url` then.
   */
  directUrl: string | null;
  /** Null for options and goal resources, which have no done state. */
  done: boolean | null;
  resource: StudyOptionResource | null;
  section: StudyOption["section"];
  /** Every pre-filled call for this item: plan ticks, session logs, bookmark write-backs. */
  actions: StudyAction[];
}

/**
 * Resolve any id the daily options mention (an option, a plan item, a carried-over item, a daily or
 * scheduled task, or a goal resource's `itemId`) to its full detail and pre-filled calls. The compact
 * daily options leave these out; the LLM fetches them once the learner says they did something.
 * Returns null for an unknown id.
 */
export function studyItemFollowUp(input: StudyOptionsInput, id: string): StudyItemFollowUp | null {
  const ctx = contextFor(input);
  const lineup = currentLineup(input);
  const settings = input.startSettings;
  const fromSuggestion = (
    s: StartSuggestion,
    source: StudyItemSource,
    done: boolean | null,
    actions: StudyAction[],
  ): StudyItemFollowUp => ({
    id: s.id,
    source,
    title: s.title,
    url: studyUrl(input.baseUrl, s.to, s.params, s.search),
    directUrl: resolveDirectUrl(ctx, suggestionRef(s)),
    done,
    ...itemTarget(ctx, s),
    actions,
  });

  const planned = lineup.items.find(i => i.id === id);
  if (planned) {
    return fromSuggestion(planned, "lineup", planned.done, [
      ...planItemActions(ctx, id, true),
      ...actionsFor(ctx, planned),
    ]);
  }
  const carried = settings.deferred.find(d => d.id === id && d.deferredTo <= input.date);
  if (carried) {
    return fromSuggestion(carried, "carried-over", carried.done, [
      addToPlanAction(id),
      ...planItemActions(ctx, id, true),
      ...actionsFor(ctx, carried),
    ]);
  }
  const pool = planPool(input, lineup.exclusions);
  const rank = pool.findIndex(s => s.id === id);
  if (rank >= 0) {
    const option = toOption(ctx, pool[rank], rank + 1);
    return {
      ...fromSuggestion(pool[rank], "option", null, option.actions),
      url: option.url,
    };
  }
  const doneIds = new Set(
    settings.dailyTaskDone?.date === input.date ? settings.dailyTaskDone.doneIds : [],
  );
  const task = settings.dailyTasks.find(t => t.id === id);
  if (task) {
    const item = dailyTaskItem(ctx, task, doneIds);
    return {
      ...item,
      source: "daily-task",
      ...itemTarget(ctx, {
        resourceId: task.resourceId,
      }),
    };
  }
  const scheduled = settings.scheduledTasks.find(t => t.id === id && t.date === input.date);
  if (scheduled) {
    const item = scheduledItem(ctx, scheduled);
    const target = scheduled.target;
    return {
      ...item,
      source: "scheduled",
      ...itemTarget(
        ctx,
        target.kind === "resource"
          ? {
              resourceId: target.resourceId,
              sectionId: target.section?.id,
            }
          : {},
      ),
    };
  }
  const goalRef = (input.profile?.goals ?? [])
    .flatMap(g => g.resources)
    .find(r => `goal-resource-${r.resourceId}` === id);
  if (goalRef) {
    const resource = goalResource(ctx, goalRef);
    return {
      id,
      source: "goal-resource",
      title: resource.title ?? goalRef.resourceId,
      url: resource.url,
      directUrl: resource.directUrl,
      done: null,
      ...itemTarget(ctx, {
        resourceId: goalRef.resourceId,
        sectionId: resource.nextSectionId ?? undefined,
      }),
      actions: resource.actions,
    };
  }
  return null;
}

/** `GET/PATCH /api/settings/study`. */
export interface StudySettings {
  /**
   * The address TripTap is reached at (e.g. a Tailnet URL), used to make study links absolute. The
   * server can't reliably learn its own public address behind the gateway, so it's configured.
   */
  publicBaseUrl: string | null;
}

/** Tri-state per field: omit = leave, null/"" = clear. */
export interface UpdateStudySettingsInput {
  publicBaseUrl?: string | null;
}

/** Body of `POST /api/study/answer`. */
export interface AnswerStudyQuestionInput {
  questionSheetId: string;
  slotId: string;
  value: string;
  /** Only when the learner asked for feedback; stored as the entry's correction. */
  feedback?: {
    correct: boolean;
    correction?: string | null;
    reasoning?: string | null;
    intendedMeaning?: string | null;
    actualMeaning?: string | null;
  };
}

/** One logged call to the study API, as the LLM log page shows it. */
export interface StudyApiLogEntry {
  id: string;
  createdAt: string;
  method: string;
  path: string;
  query: string | null;
  requestBody: unknown;
  responseBody: unknown;
  statusCode: number;
  durationMs: number;
}

/** Base URL normalised for link building: trimmed, no trailing slash; "" when unset. */
export function normalizeBaseUrl(raw: string | null | undefined): string {
  return (raw ?? "").trim().replace(/\/+$/, "");
}

/**
 * The calendar date (YYYY-MM-DD) for `now` in a zone whose `Date#getTimezoneOffset()` is
 * `tzOffsetMinutes` (New York in winter = 300). Lineups and daily-task check-offs are keyed by it.
 */
export function calendarDateAt(now: Date, tzOffsetMinutes: number): string {
  return new Date(now.getTime() - tzOffsetMinutes * 60_000).toISOString().slice(0, 10);
}
