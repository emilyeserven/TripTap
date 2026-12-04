/**
 * The Start Something / Today's Plan engine: the ranked suggestion pool the daily lineup is built from,
 * plus the recurring daily-task resolver. Pure functions over already-fetched data, shared so the
 * Start page and the API's LLM-facing daily options rank identically.
 */

import type { AnswerSheet } from "./answer-sheet.js";
import type { GrammarNote } from "./grammar-note.js";
import type {
  BookmarkResource,
  BookmarkSectionMatch,
  BookmarkSectionNode,
  BookmarkSectionRef,
  ComplexityScale,
  DrillTagMap,
  LearningAreaTagMap,
  MaterialTypeTagMap,
} from "./index.js";
import type { LearnerProfile } from "./learner-profile.js";
import type { LearningArea, QuestionSheet } from "./question-sheet.js";
import type {
  LineupExclusions,
  LineupItem,
  LineupSessionType,
  StartSuggestionKind,
} from "./start.js";
import type { WritingPrompt } from "./writing-prompt.js";
import type { XpSummary } from "./xp.js";

import { dueDateMet } from "./answer-sheet-slots.js";
import {
  matchesComplexity,
  resourceDrillTags,
  resourceLearningAreas,
  resourceMaterialTypes,
} from "./bookmark-resource-tags.js";
import { LEARNING_AREAS } from "./question-sheet.js";

/** True when a due date has passed, or falls within the next `days` days. */
export function isDueSoon(dueDate: string, now: Date, days: number): boolean {
  const horizon = now.getTime() + days * 24 * 60 * 60 * 1000;
  return new Date(dueDate).getTime() <= horizon;
}

/**
 * The route targets each excludable session type produces, used to drop suggestions for excluded
 * activities. Due question sheets deliberately map to no session type — deadlines always surface.
 */
export const SESSION_TYPE_ROUTES: Record<LineupSessionType, string[]> = {
  reading: ["/reading-sessions/new"],
  listening: ["/listening-sessions/new"],
  shadowing: ["/shadowing/new"],
  writing: ["/my-writing", "/writing-prompts/$id"],
  drills: ["/drill-sessions/new"],
  practice: ["/practice"],
};

/**
 * Content-status preference for suggestions (lower = preferred): actively-consumed and queued material
 * first, done/abandoned last. Unknown/unset statuses sit in the neutral middle. Read from the bookmark
 * app's "Content Status" choices property.
 */
const CONTENT_STATUS_RANK: Record<string, number> = {
  "reading": 0,
  "shortlist": 1,
  "paused": 2,
  "not-started": 3,
  "ai-summary-queue": 4,
  "summarized-by-ai": 4,
  "finished": 5,
  "dropped": 6,
};

function contentStatusRank(status: string | null): number {
  return status && status in CONTENT_STATUS_RANK ? CONTENT_STATUS_RANK[status] : 3;
}

/**
 * Parse a section's raw `startValue` into a sortable number: a `HH:MM:SS(.mmm)` / `M:SS` timestamp to
 * seconds, a plain page number to itself. Null when it can't be read (caller keeps upstream order).
 */
export function parseStartValue(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (/^(\d+:)?\d{1,2}:\d{2}(\.\d+)?$/.test(trimmed)) {
    return trimmed.split(":").reduce((acc, part) => acc * 60 + Number(part), 0);
  }
  return null;
}

/** How far ahead (in days) a due question sheet counts as a "do this first" suggestion. */
const DUE_SOON_DAYS = 7;
/** Cap on due-sheet suggestions so one busy week doesn't crowd out the lowest-area pick. */
const DUE_LIMIT = 2;

/**
 * One ranked Start Something suggestion. `to`/`params`/`search` describe the router link; the Start
 * page renders them with a `Link`.
 */
export interface StartSuggestion {
  id: string;
  kind: StartSuggestionKind;
  /** The learning area this suggestion practices; null when it spans several. */
  area: LearningArea | null;
  title: string;
  /** Supporting line ("Because Speaking is your lowest area", the section to do, …); null if none. */
  description: string | null;
  to: string;
  params?: Record<string, string>;
  search?: Record<string, string>;
  /** The bookmark resource this pick was built from (content picks only), so the lineup can retarget it. */
  resourceId?: string;
  /** The specific section of that resource, when this is a section pick (absent for whole-resource picks). */
  sectionId?: string;
}

/** Everything the ranker reads. All optional except the XP summary — absent data just narrows picks. */
export interface StartRecommendationInput {
  summary: XpSummary;
  profile?: LearnerProfile;
  questionSheets?: QuestionSheet[];
  answerSheets?: AnswerSheet[];
  /**
   * When true, a due question sheet with any attempt at all counts as done and drops out of the due
   * picks. Off (the Start page) keeps the stricter rule: a completed attempt dated inside the window.
   */
  anyAttemptMeetsDue?: boolean;
  grammarNotes?: GrammarNote[];
  writingPrompts?: WritingPrompt[];
  areaTags?: LearningAreaTagMap;
  /** Every bookmark section (the Start Something pool). */
  sections?: BookmarkSectionMatch[];
  /** Every Collections resource (the whole pool, with custom properties). */
  resources?: BookmarkResource[];
  /** All resources by bookmark id, so a section can read its owning bookmark's complexity/status/type. */
  resourcesById?: Record<string, BookmarkResource>;
  /** The material-type → tag map, for detecting Sequential vs Out-of-Order resources. */
  materialTypeTags?: MaterialTypeTagMap;
  /** The complexity scale, for the complexity-band filter. */
  complexityScale?: ComplexityScale | null;
  /** Today's lineup exclusions — excluded properties never produce suggestions. */
  exclusions?: LineupExclusions;
  /** Bookmark ids in the learner's basket; boosted to the front of the pick pools. */
  favoriteResourceIds?: string[];
  now: Date;
}

/**
 * The non-excluded area with the least all-time XP (ties break in `LEARNING_AREAS` order); null when
 * every area is excluded for the day.
 */
export function lowestXpArea(
  summary: XpSummary,
  excludedAreas: LearningArea[] = [],
): LearningArea | null {
  const byArea = new Map(summary.areas.map(a => [a.area, a.xp]));
  const candidates = LEARNING_AREAS.filter(area => !excludedAreas.includes(area));
  let lowest: LearningArea | null = null;
  for (const area of candidates) {
    if (lowest === null || (byArea.get(area) ?? 0) < (byArea.get(lowest) ?? 0)) lowest = area;
  }
  return lowest;
}

/** Drop sections/resources whose media type is excluded today (unknown media types pass). */
function allowedByMediaType(mediaType: string | null, exclusions: LineupExclusions | undefined) {
  return !mediaType || !(exclusions?.mediaTypes ?? []).includes(mediaType);
}

/** True when a resource's complexity is inside the day's band (unrated resources pass when no band). */
function withinComplexity(
  resource: BookmarkResource | undefined,
  input: StartRecommendationInput,
): boolean {
  const scale = input.complexityScale ?? null;
  if (!scale || !resource) return true;
  const min = input.exclusions?.complexityMin ?? scale.min;
  const max = input.exclusions?.complexityMax ?? scale.max;
  return matchesComplexity(resource, min, max, scale);
}

/**
 * Gate a bookmark's sections by its material type. Sequential-Material bookmarks only offer the first
 * not-yet-completed section (by `startValue` order) — don't skip ahead. Out-of-Order (or untagged)
 * bookmarks offer every uncompleted section. Completed sections are never offered either way.
 * Operates across a mixed-bookmark list, grouping by bookmark id.
 */
function gateSequentialSections(
  sections: BookmarkSectionMatch[],
  input: StartRecommendationInput,
): BookmarkSectionMatch[] {
  const materialTypeTags = input.materialTypeTags ?? {};
  const byBookmark = new Map<string, BookmarkSectionMatch[]>();
  for (const s of sections) {
    const list = byBookmark.get(s.bookmarkId) ?? [];
    list.push(s);
    byBookmark.set(s.bookmarkId, list);
  }
  const out: BookmarkSectionMatch[] = [];
  for (const [bookmarkId, group] of byBookmark) {
    const resource = input.resourcesById?.[bookmarkId];
    const sequential = resource
      && resourceMaterialTypes(resource.tagIds, materialTypeTags).includes("Sequential Material");
    if (!sequential) {
      // Completed sections are never suggested, whatever the material type.
      out.push(...group.filter(s => !s.section.completed));
      continue;
    }
    // Next actionable section = the first uncompleted one in document order.
    const ordered = [...group].sort((a, b) => {
      const av = parseStartValue(a.section.startValue);
      const bv = parseStartValue(b.section.startValue);
      if (av !== null && bv !== null) return av - bv;
      return a.section.label.localeCompare(b.section.label);
    });
    const next = ordered.find(s => !s.section.completed);
    if (next) out.push(next);
  }
  return out;
}

/** The goals that explicitly target `area`, used to explain why a pick matters. */
function goalsForArea(profile: LearnerProfile | undefined, area: LearningArea) {
  return (profile?.goals ?? []).filter(goal => goal.learningAreas.includes(area));
}

/** Link search params prefilling a new-session form with a section's owning bookmark. */
function bookmarkSearch(match: BookmarkSectionMatch): Record<string, string> {
  return {
    bookmarkId: match.bookmarkId,
    bookmarkTitle: match.bookmarkTitle,
    ...(match.bookmarkUrl
      ? {
        bookmarkUrl: match.bookmarkUrl,
      }
      : {}),
  };
}

/** True when the sheet's due date counts as handled (see `anyAttemptMeetsDue`). */
function dueSheetDone(input: StartRecommendationInput, sheet: QuestionSheet): boolean {
  const attempts = (input.answerSheets ?? []).filter(a => a.questionSheetId === sheet.id);
  return input.anyAttemptMeetsDue ? attempts.length > 0 : dueDateMet(sheet, attempts);
}

/** Overdue/soon-due question sheets not yet satisfied by an answer sheet. */
function dueSheetSuggestions(input: StartRecommendationInput): StartSuggestion[] {
  return (input.questionSheets ?? [])
    .filter((sheet): sheet is QuestionSheet & { dueDate: string } => sheet.dueDate !== null)
    .filter(sheet => isDueSoon(sheet.dueDate, input.now, DUE_SOON_DAYS))
    .filter(sheet => !dueSheetDone(input, sheet))
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
    .slice(0, DUE_LIMIT)
    .map(sheet => ({
      id: `due-${sheet.id}`,
      kind: "due-sheet" as const,
      area: sheet.learningAreas?.[0] ?? null,
      title: `Answer "${sheet.title}"`,
      description: "It has a due date coming up.",
      to: "/question-sheets/$id",
      params: {
        id: sheet.id,
      },
    }));
}

/** The identity fields shared by every area pick, before the arm fills in title/link/search. */
type AreaBase = Pick<StartSuggestion, "id" | "kind" | "area">;

/** The whole-resource search payload for a shadowing/listening session (id + title + optional url). */
function resourceSessionSearch(resource: BookmarkResource): Record<string, string> {
  return {
    bookmarkId: resource.id,
    bookmarkTitle: resource.title,
    ...(resource.url
      ? {
        bookmarkUrl: resource.url,
      }
      : {}),
  };
}

/** Speaking (shadowing) pick: a tagged section, else a whole resource, else a bare session start. */
function speakingSuggestion(
  base: AreaBase,
  section: BookmarkSectionMatch | undefined,
  resource: BookmarkResource | undefined,
  why: string,
): StartSuggestion {
  if (section) {
    return {
      ...base,
      title: `Shadow "${section.section.label}" of ${section.bookmarkTitle}`,
      description: why,
      to: "/shadowing/new",
      search: bookmarkSearch(section),
    };
  }
  return {
    ...base,
    title: resource ? `Shadow a bit of ${resource.title}` : "Start a short shadowing session",
    description: why,
    to: "/shadowing/new",
    ...(resource
      ? {
        search: resourceSessionSearch(resource),
      }
      : {}),
  };
}

/** Listening pick: a tagged section, else a whole resource, else a bare session start. */
function listeningSuggestion(
  base: AreaBase,
  section: BookmarkSectionMatch | undefined,
  resource: BookmarkResource | undefined,
  why: string,
): StartSuggestion {
  if (section) {
    return {
      ...base,
      title: `Listen to "${section.section.label}" of ${section.bookmarkTitle}`,
      description: why,
      to: "/listening-sessions/new",
      search: bookmarkSearch(section),
    };
  }
  return {
    ...base,
    title: resource
      ? `Listen to a bit of ${resource.title}`
      : "Start a short listening session",
    description: why,
    to: "/listening-sessions/new",
    ...(resource
      ? {
        search: resourceSessionSearch(resource),
      }
      : {}),
  };
}

/** Reading pick: carries the resource (and section, when picked) so the reading form preselects them. */
function readingSuggestion(
  base: AreaBase,
  section: BookmarkSectionMatch | undefined,
  resource: BookmarkResource | undefined,
  why: string,
): StartSuggestion {
  const title = section
    ? `Read "${section.section.label}" of ${section.bookmarkTitle}`
    : resource
      ? `Read a bit of ${resource.title}`
      : "Start a short reading session";
  const search = section
    ? sessionSearch(
      "/reading-sessions/new",
      section.bookmarkId,
      section.bookmarkTitle,
      section.bookmarkUrl,
      section.section,
    )
    : resource
      ? sessionSearch("/reading-sessions/new", resource.id, resource.title, resource.url)
      : null;
  return {
    ...base,
    title,
    description: why,
    to: "/reading-sessions/new",
    ...(search
      ? {
        search,
        ...(section
          ? {
            resourceId: section.bookmarkId,
            sectionId: section.section.id,
          }
          : resource
            ? {
              resourceId: resource.id,
            }
            : {}),
      }
      : {}),
  };
}

/** Writing pick: the first writing prompt if there is one, else the free My Writing entry. */
function writingSuggestion(base: AreaBase, input: StartRecommendationInput, why: string): StartSuggestion {
  const prompt = input.writingPrompts?.[0];
  if (prompt) {
    return {
      ...base,
      title: `Write from the prompt "${prompt.title ?? prompt.text}"`,
      description: why,
      to: "/writing-prompts/$id",
      params: {
        id: prompt.id,
      },
    };
  }
  return {
    ...base,
    title: "Write a few sentences in My Writing",
    description: why,
    to: "/my-writing",
  };
}

/** Grammar pick: a basketed note first, then a goal-aligned note, else the grammar-notes list. */
function grammarSuggestion(base: AreaBase, input: StartRecommendationInput, why: string): StartSuggestion {
  const starred = (input.grammarNotes ?? []).find(note => note.starred);
  const goalTerm = (input.profile?.goals ?? []).flatMap(goal => goal.grammarTerms)[0];
  const goalNote = goalTerm
    ? (input.grammarNotes ?? []).find(note => note.tagId === goalTerm.id)
    : undefined;
  const note = starred ?? goalNote;
  if (note) {
    return {
      ...base,
      title: `Review the grammar point "${note.title}"`,
      description: starred ? `${why} It's in your basket.` : why,
      to: "/grammar-notes/$id",
      params: {
        id: note.id,
      },
    };
  }
  return {
    ...base,
    title: "Review a grammar note",
    description: why,
    to: "/grammar-notes",
  };
}

/**
 * The concrete pick for one area. Prefers a tagged bookmark *section* (quick and contained), then a
 * whole tagged resource, then the bare session entry point. `section`/`resource` are the already
 * filtered-and-ordered top candidates for this area (empty for non-lowest areas → a bare link). The
 * per-area logic lives in one helper each; this dispatches by area.
 */
function areaSuggestion(
  input: StartRecommendationInput,
  area: LearningArea,
  section: BookmarkSectionMatch | undefined,
  resource: BookmarkResource | undefined,
  why: string,
): StartSuggestion {
  const base: AreaBase = {
    id: `area-${area}`,
    kind: "area",
    area,
  };

  switch (area) {
    case "Speaking":
      return speakingSuggestion(base, section, resource, why);
    case "Listening":
      return listeningSuggestion(base, section, resource, why);
    case "Reading":
      return readingSuggestion(base, section, resource, why);
    case "Writing":
      return writingSuggestion(base, input, why);
    case "Grammar":
      return grammarSuggestion(base, input, why);
    case "Vocabulary":
      return {
        ...base,
        title: "Do a quick practice pass",
        description: why,
        to: "/practice",
      };
  }
}

/** A basketed grammar point always surfaces (even when Grammar isn't the lowest area). */
function starredGrammarSuggestion(
  input: StartRecommendationInput,
  alreadySuggested: Set<string>,
): StartSuggestion | null {
  const starred = (input.grammarNotes ?? []).filter(note => note.starred);
  const note = starred.find(n => !alreadySuggested.has(n.id));
  if (!note) return null;
  return {
    id: `starred-${note.id}`,
    kind: "starred-grammar",
    area: "Grammar",
    title: `Revisit "${note.title}"`,
    description: "This grammar point is in your basket.",
    to: "/grammar-notes/$id",
    params: {
      id: note.id,
    },
  };
}

/** One suggestion per goal, from its grammar terms (a matching note) — light-touch goal nudges. */
function goalSuggestions(
  input: StartRecommendationInput,
  alreadySuggested: Set<string>,
): StartSuggestion[] {
  const notes = input.grammarNotes ?? [];
  return (input.profile?.goals ?? []).flatMap((goal) => {
    const note = goal.grammarTerms
      .map(term => notes.find(n => n.tagId === term.id))
      .find(n => n && !alreadySuggested.has(n.id));
    if (!note) return [];
    alreadySuggested.add(note.id);
    return [{
      id: `goal-${goal.id}`,
      kind: "goal" as const,
      area: "Grammar" as const,
      title: `Work on "${note.title}"`,
      description: `Part of your goal "${goal.title}".`,
      to: "/grammar-notes/$id",
      params: {
        id: note.id,
      },
    }];
  });
}

/** The "why this area" line, mentioning a matching goal and whether it's the lowest-XP area. */
function areaReason(input: StartRecommendationInput, area: LearningArea, isLowest: boolean): string {
  const goals = goalsForArea(input.profile, area);
  const lead = isLowest ? `${area} is your lowest area` : `Some ${area} practice`;
  return goals.length > 0 ? `${lead} and part of "${goals[0].title}".` : `${lead}.`;
}

/** The session route + verb for consuming a resource in a given area (defaults to reading it). */
export function sessionLinkFor(area: LearningArea | null): { to: string;
  verb: string; } {
  switch (area) {
    case "Speaking": return {
      to: "/shadowing/new",
      verb: "Shadow",
    };
    case "Listening": return {
      to: "/listening-sessions/new",
      verb: "Listen to",
    };
    case "Reading": return {
      to: "/reading-sessions/new",
      verb: "Read",
    };
    case "Writing": return {
      to: "/my-writing",
      verb: "Write from",
    };
    case "Grammar": return {
      to: "/grammar-notes",
      verb: "Study",
    };
    case "Vocabulary": return {
      to: "/practice",
      verb: "Practice",
    };
    default: return {
      to: "/reading-sessions/new",
      verb: "Study",
    };
  }
}

/**
 * Targets with no `validateSearch` for bookmark params — hub pages rather than session forms. Links
 * to them carry no search so the URL stays clean (TanStack would otherwise pass unknown params through).
 */
const PARAMLESS_TARGETS = new Set(["/my-writing", "/grammar-notes", "/practice"]);

/** Link search params prefilling the session form for `to` from a bookmark (and optional section). */
export function sessionSearch(
  to: string,
  bookmarkId: string,
  bookmarkTitle: string,
  bookmarkUrl: string | null,
  section: BookmarkSectionRef | null = null,
): Record<string, string> {
  if (PARAMLESS_TARGETS.has(to)) return {};
  const bookmark = {
    bookmarkId,
    bookmarkTitle,
    ...(bookmarkUrl
      ? {
        bookmarkUrl,
      }
      : {}),
    // The reading form resolves a preselected section from this JSON-encoded ref.
    ...(section
      ? {
        section: JSON.stringify(section),
      }
      : {}),
  };
  // The reading form also prefills its title box; other session forms leave the title empty.
  if (to === "/reading-sessions/new") return {
    title: bookmarkTitle,
    ...bookmark,
  };
  return bookmark;
}

/**
 * Rebuild a lineup item to point at a (possibly different) resource and, optionally, one of its
 * sections — keeping the item's activity (`to`/`area`). Backs the lineup editor's "change resource" and
 * "swap section" controls. `section` null ⇒ a whole-resource pick. The id is regenerated from the new
 * target so an equivalent Up Next suggestion is recognised as already in the lineup, matching the ids
 * {@link contentSuggestions} mints.
 */
export function retargetLineupItem(
  item: LineupItem,
  resource: BookmarkResource,
  section: BookmarkSectionRef | null,
): LineupItem {
  const {
    verb,
  } = sessionLinkFor(item.area);
  const title = section
    ? `${verb} "${section.label}" of ${resource.title}`
    : `${verb} a bit of ${resource.title}`;
  return {
    ...item,
    id: section ? `section-${section.id}` : `resource-${resource.id}`,
    title,
    search: sessionSearch(item.to, resource.id, resource.title, resource.url),
    resourceId: resource.id,
    sectionId: section?.id,
  };
}

/**
 * The area a resource is practiced in: the lowest-XP of its (non-excluded) mapped learning areas, so
 * suggestions nudge toward neglected skills. Returns `null` when the resource maps to no area (still
 * suggestable, generically), or `"excluded"` when every one of its areas is excluded today.
 */
function resourceArea(
  resource: BookmarkResource,
  input: StartRecommendationInput,
): LearningArea | null | "excluded" {
  const excluded = input.exclusions?.learningAreas ?? [];
  const areas = resourceLearningAreas(resource.tagIds, input.areaTags ?? {});
  if (areas.length === 0) return null;
  const usable = areas.filter(a => !excluded.includes(a));
  if (usable.length === 0) return "excluded";
  const byXp = new Map(input.summary.areas.map(a => [a.area, a.xp]));
  return usable.reduce((lowest, a) => ((byXp.get(a) ?? 0) < (byXp.get(lowest) ?? 0) ? a : lowest));
}

/**
 * Whether the learner has already begun a resource: some reading/watching progress logged upstream, or
 * at least one of its sections marked completed. Started resources are nudged ahead of untouched ones so
 * suggestions lean toward finishing what you began (Content Status is a separate, later rank tier).
 */
function isStarted(
  resource: BookmarkResource | undefined,
  sections: BookmarkSectionMatch[],
): boolean {
  if (!resource) return false;
  return (resource.progress?.current ?? 0) > 0 || sections.some(s => s.section.completed);
}

/**
 * A sortable rank for a content pick: neglected area first, then basketed, then already-started, then
 * content status. The bookmarks host's own Favorite flag is a weaker middle tier — TripTap can't write
 * it, so it's a hint rather than a choice. `sections` are the resource's own sections (for the started
 * check).
 */
function contentRank(
  resource: BookmarkResource | undefined,
  area: LearningArea | null,
  input: StartRecommendationInput,
  favoriteIds: string[],
  sections: BookmarkSectionMatch[],
): [number, number, number, number] {
  const byXp = new Map(input.summary.areas.map(a => [a.area, a.xp]));
  return [
    area ? byXp.get(area) ?? 0 : Number.MAX_SAFE_INTEGER,
    resource && favoriteIds.includes(resource.id) ? 0 : resource?.favorite ? 1 : 2,
    isStarted(resource, sections) ? 0 : 1,
    contentStatusRank(resource?.contentStatus ?? null),
  ];
}

interface ContentPick {
  suggestion: StartSuggestion;
  rank: [number, number, number, number];
  bookmarkId: string;
}

/**
 * Round-robin content picks across their owning bookmarks so consecutive suggestions come from
 * different resources — otherwise one section-heavy book dominates the whole list. Bookmarks keep
 * their rank order (best resource's first item still leads); within a bookmark, section order holds.
 */
function interleaveByBookmark(picks: ContentPick[]): ContentPick[] {
  const queues = new Map<string, ContentPick[]>();
  const order: string[] = [];
  for (const pick of picks) {
    const q = queues.get(pick.bookmarkId);
    if (q) {
      q.push(pick);
    }
    else {
      queues.set(pick.bookmarkId, [pick]);
      order.push(pick.bookmarkId);
    }
  }
  const out: ContentPick[] = [];
  let dealt = true;
  while (dealt) {
    dealt = false;
    for (const bookmarkId of order) {
      const next = queues.get(bookmarkId)?.shift();
      if (next) {
        out.push(next);
        dealt = true;
      }
    }
  }
  return out;
}

/**
 * The content pick(s) for one already-vetted resource: one suggestion per gated section, or a single
 * whole-resource suggestion when it has no usable sections. `rank` is identical across a resource's
 * picks, so it is computed once.
 */
function buildContentPicks(
  resource: BookmarkResource,
  area: LearningArea | null,
  to: string,
  verb: string,
  sections: BookmarkSectionMatch[],
  rawSections: BookmarkSectionMatch[],
  input: StartRecommendationInput,
  favoriteIds: string[],
): ContentPick[] {
  const description = area ? `${area} practice from your resources.` : "From your resources.";
  const rank = contentRank(resource, area, input, favoriteIds, rawSections);

  if (sections.length > 0) {
    return sections.map((match): ContentPick => ({
      suggestion: {
        id: `section-${match.section.id}`,
        kind: "area",
        area,
        title: `${verb} "${match.section.label}" of ${resource.title}`,
        description,
        to,
        search: sessionSearch(to, resource.id, resource.title, resource.url, match.section),
        resourceId: resource.id,
        sectionId: match.section.id,
      },
      rank,
      bookmarkId: resource.id,
    }));
  }

  return [{
    suggestion: {
      id: `resource-${resource.id}`,
      kind: "area",
      area,
      title: `${verb} a bit of ${resource.title}`,
      description,
      to,
      search: sessionSearch(to, resource.id, resource.title, resource.url),
      resourceId: resource.id,
    },
    rank,
    bookmarkId: resource.id,
  }];
}

/**
 * Turn every resource (and its sections) into suggestions. A resource with usable sections yields one
 * suggestion per section; a section-less resource yields one whole-resource suggestion. Filters by the
 * day's exclusions (media type, complexity, learning area) and gates Sequential-Material resources to
 * their next uncompleted section.
 */
function contentSuggestions(input: StartRecommendationInput, favoriteIds: string[]): ContentPick[] {
  const {
    exclusions,
  } = input;
  const sectionsByBookmark = new Map<string, BookmarkSectionMatch[]>();
  for (const s of input.sections ?? []) {
    const list = sectionsByBookmark.get(s.bookmarkId) ?? [];
    list.push(s);
    sectionsByBookmark.set(s.bookmarkId, list);
  }

  const picks: ContentPick[] = [];
  for (const resource of input.resources ?? []) {
    if (!allowedByMediaType(resource.mediaType, exclusions)) continue;
    if (!withinComplexity(resource, input)) continue;
    const area = resourceArea(resource, input);
    if (area === "excluded") continue;

    const {
      to, verb,
    } = sessionLinkFor(area);
    // If today's session type for this area is excluded, skip the whole resource.
    if ((exclusions?.sessionTypes ?? []).some(type => SESSION_TYPE_ROUTES[type].includes(to))) continue;

    const rawSections = sectionsByBookmark.get(resource.id) ?? [];
    const sections = gateSequentialSections(rawSections, input);
    picks.push(...buildContentPicks(resource, area, to, verb, sections, rawSections, input, favoriteIds));
  }
  return picks;
}

/**
 * The ranked Start Something list: due sheets first, then a concrete pick for each non-excluded area
 * ordered by ascending XP (the lowest area gets the rich section/resource pick from the loaded pools;
 * the rest get their bare session link), then a starred grammar point and goal nudges. Returns the
 * whole pool — the page shows a window of it and rerolls through the rest.
 */
export function buildStartSuggestions(input: StartRecommendationInput): StartSuggestion[] {
  const {
    exclusions,
  } = input;
  const favoriteIds = input.favoriteResourceIds ?? [];
  const excludedAreas = exclusions?.learningAreas ?? [];
  const byXp = new Map(input.summary.areas.map(a => [a.area, a.xp]));

  const suggestions: StartSuggestion[] = [...dueSheetSuggestions(input)];

  // Every resource + section becomes a candidate, ordered neglected-area-first, then favorite, then
  // content status — then round-robined across bookmarks so the reroll window is varied rather than
  // three sections of the same book.
  const ranked = contentSuggestions(input, favoriteIds).sort((a, b) => {
    for (let i = 0; i < a.rank.length; i++) {
      if (a.rank[i] !== b.rank[i]) return a.rank[i] - b.rank[i];
    }
    return 0;
  });
  suggestions.push(...interleaveByBookmark(ranked).map(p => p.suggestion));

  // Built-in per-area picks (generic session link, or a writing prompt / grammar note / practice pass
  // for areas Resources don't cover), one per non-excluded area, lowest XP first — baseline variety.
  const rankedAreas = LEARNING_AREAS
    .filter(area => !excludedAreas.includes(area))
    .sort((a, b) => (byXp.get(a) ?? 0) - (byXp.get(b) ?? 0));
  rankedAreas.forEach((area, i) => {
    suggestions.push(areaSuggestion(input, area, undefined, undefined, areaReason(input, area, i === 0)));
  });

  // A standing drill nudge: drills were previously never suggested at all, making the "exclude
  // drills" lineup option filter nothing. Area Grammar (the drills default) and the drills session
  // type both gate it via the shared filter below.
  // TODO: enrich with recurring-mistake data (lib/drill-recurring.ts) once drill sessions are
  // plumbed into StartRecommendationInput.
  suggestions.push({
    id: "drill-nudge",
    kind: "area",
    area: "Grammar",
    title: "Run a quick drill session",
    description: "Short, targeted reps on what you get wrong.",
    to: "/drill-sessions/new",
  });

  // Track grammar-note ids already used so the starred/goal slots don't repeat an area pick.
  const usedNoteIds = new Set<string>(
    suggestions.flatMap(s => (s.to === "/grammar-notes/$id" && s.params ? [s.params.id] : [])),
  );
  const starred = starredGrammarSuggestion(input, usedNoteIds);
  if (starred) {
    if (starred.params) usedNoteIds.add(starred.params.id);
    suggestions.push(starred);
  }
  suggestions.push(...goalSuggestions(input, usedNoteIds));

  // Dedupe by id, then drop anything pointing at an activity excluded for today, or a non-due
  // suggestion for an excluded area (due sheets map to no session type and always surface).
  const seen = new Set<string>();
  const excludedRoutes = new Set(
    (exclusions?.sessionTypes ?? []).flatMap(type => SESSION_TYPE_ROUTES[type]),
  );
  return suggestions.filter((s) => {
    if (seen.has(s.id)) return false;
    seen.add(s.id);
    return !excludedRoutes.has(s.to)
      && !(s.area && excludedAreas.includes(s.area) && s.kind !== "due-sheet");
  });
}

/** Group section nodes by parent id, preserving array order (or `startValue` order for sequential material). */
function childrenByParent(
  tree: BookmarkSectionNode[],
  sequential: boolean,
): Map<string | null, BookmarkSectionNode[]> {
  const map = new Map<string | null, BookmarkSectionNode[]>();
  for (const node of tree) {
    const key = node.parentId ?? null;
    const list = map.get(key);
    if (list) list.push(node);
    else map.set(key, [node]);
  }
  if (sequential) {
    for (const list of map.values()) {
      list.sort((a, b) =>
        (parseStartValue(a.startValue) ?? Number.POSITIVE_INFINITY)
        - (parseStartValue(b.startValue) ?? Number.POSITIVE_INFINITY));
    }
  }
  return map;
}

/** Pre-order traversal (root → children) of the section tree, cycle-safe. */
function preorder(tree: BookmarkSectionNode[], sequential: boolean): BookmarkSectionNode[] {
  const children = childrenByParent(tree, sequential);
  const out: BookmarkSectionNode[] = [];
  const seen = new Set<string>();
  const visit = (parentId: string | null) => {
    for (const node of children.get(parentId) ?? []) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push(node);
      visit(node.id);
    }
  };
  visit(null);
  return out;
}

/**
 * The next section to work on in a resource's Sections tree: the first **uncompleted leaf** in reading
 * order (a leaf is the actual unit of work), falling back to the first uncompleted node when there are
 * no uncompleted leaves. `sequential` orders siblings by `startValue` (for Sequential Material) rather
 * than upstream array order. Null when every section is completed (or the tree is empty).
 */
export function nextUncompletedSection(
  tree: BookmarkSectionNode[],
  sequential: boolean,
): BookmarkSectionNode | null {
  if (tree.length === 0) return null;
  const ordered = preorder(tree, sequential);
  const hasChildren = new Set(
    tree.map(n => n.parentId).filter((id): id is string => Boolean(id)),
  );
  const isLeaf = (n: BookmarkSectionNode) => !hasChildren.has(n.id);
  return ordered.find(n => !n.completed && isLeaf(n))
    ?? ordered.find(n => !n.completed)
    ?? null;
}

/** Build a stored section reference (id/type/values + a `Parent › Child` breadcrumb) from a tree node. */
function sectionNodeToRef(
  node: BookmarkSectionNode,
  tree: BookmarkSectionNode[],
): BookmarkSectionRef {
  const byId = new Map(tree.map(n => [n.id, n]));
  const parts: string[] = [];
  const seen = new Set<string>();
  let cur: BookmarkSectionNode | undefined = node;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    parts.unshift(cur.name || cur.type);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return {
    id: node.id,
    label: parts.join(" › "),
    type: node.type,
    startValue: node.startValue,
    endValue: node.endValue,
  };
}

/** What a daily-task card links to, derived live from its resource. */
export interface DailyTaskAction {
  /** "reading-section" = next section; "drill" = new drill; "reading" = whole-resource reading. */
  kind: "reading-section" | "drill" | "reading";
  /** The link/card label (a section breadcrumb, or the resource title). */
  label: string;
  to: string;
  search: Record<string, string>;
}

/**
 * Resolve a daily task's action from its resource (confirmed rules):
 * - has sections with an uncompleted one → a Reading session prefilled with the **next uncompleted
 *   section** ("sections win", even if also Drills-tagged);
 * - else Drills-tagged and section-less → a new **Drill** session for the resource;
 * - else → a whole-resource **Reading** session.
 */
export function resolveDailyTaskAction({
  resource,
  sectionTree,
  drillTags,
  sequential,
}: {
  resource: Pick<BookmarkResource, "id" | "title" | "url" | "tagIds">;
  sectionTree: BookmarkSectionNode[];
  drillTags: DrillTagMap;
  sequential: boolean;
}): DailyTaskAction {
  const next = nextUncompletedSection(sectionTree, sequential);
  if (next) {
    const ref = sectionNodeToRef(next, sectionTree);
    return {
      kind: "reading-section",
      label: ref.label,
      to: "/reading-sessions/new",
      search: sessionSearch("/reading-sessions/new", resource.id, resource.title, resource.url, ref),
    };
  }
  if (sectionTree.length === 0 && resourceDrillTags(resource.tagIds, drillTags).length > 0) {
    return {
      kind: "drill",
      label: `Drill: ${resource.title}`,
      to: "/drill-sessions/new",
      search: {
        bookmarkId: resource.id,
        bookmarkTitle: resource.title,
        ...(resource.url
          ? {
            bookmarkUrl: resource.url,
          }
          : {}),
      },
    };
  }
  return {
    kind: "reading",
    label: resource.title,
    to: "/reading-sessions/new",
    search: sessionSearch("/reading-sessions/new", resource.id, resource.title, resource.url, null),
  };
}
