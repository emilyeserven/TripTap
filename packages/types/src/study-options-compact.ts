/**
 * The compact `GET /api/study/daily-options` response (the default; `?verbose=true` gives the full
 * {@link DailyStudyOptions}). Two things dominated the full shape: pre-filled calls repeated on every
 * item, and long page links (a reading link carries the book title, its URL and the section as JSON).
 * Here the calls become one top-level list with `{id}` placeholders, an item's pre-filled calls come
 * from `GET /api/study/items/{id}` once the learner did something, and long links become short
 * `/api/study/go/{id}` redirects. `directUrl` (the item's link in its own app, or null) is never
 * shortened, so a report can link straight there. Every option is still returned: the LLM gets as
 * much to choose from.
 */

import type {
  DailyStudyOptions,
  StudyAction,
  StudyFixedItem,
  StudyGoal,
  StudyGoalResource,
  StudyLineupItem,
  StudyOption,
} from "./study-options.js";

/** Links longer than this become a `/api/study/go/{id}` redirect. */
export const COMPACT_LINK_MAX = 100;

export interface CompactStudyOption extends Omit<StudyOption, "actions" | "resource" | "section"> {
  resource: { id: string; title: string } | null;
  section: { id: string; label: string } | null;
}

export type CompactStudyItem = Omit<StudyFixedItem, "actions">;

export interface CompactStudyLineupItem extends CompactStudyItem {
  kind: StudyLineupItem["kind"];
  area: StudyLineupItem["area"];
}

export interface CompactStudyGoalResource extends Omit<
  StudyGoalResource,
  "actions" | "sections" | "url"
> {
  sectionsTotal: number;
}

export interface CompactStudyGoal extends Omit<StudyGoal, "resources"> {
  resources: CompactStudyGoalResource[];
}

export interface CompactDailyStudyOptions extends Omit<
  DailyStudyOptions,
  "detail" | "options" | "fixed" | "goals" | "lineup"
> {
  detail: "compact";
  /** Every call, once, with `{id}` placeholders. Item-specific pre-filled calls: `followUp`. */
  actions: StudyAction[];
  goals: { main: CompactStudyGoal | null; subs: CompactStudyGoal[] };
  fixed: Omit<
    DailyStudyOptions["fixed"],
    "dueSheets" | "dailyTasks" | "scheduledToday" | "carriedOver"
  > & {
    dueSheets: CompactStudyOption[];
    dailyTasks: CompactStudyItem[];
    scheduledToday: CompactStudyItem[];
    carriedOver: CompactStudyItem[];
  };
  options: CompactStudyOption[];
  lineup: Omit<DailyStudyOptions["lineup"], "items"> & { items: CompactStudyLineupItem[] };
}

/** The day after `date` (YYYY-MM-DD). */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** The shared call list that replaces the per-item `actions`. */
function compactActions(full: DailyStudyOptions): StudyAction[] {
  return [
    {
      name: "addToPlan",
      method: "POST",
      path: "/api/study/plan",
      body: {
        optionIds: ["<option id>", "<option id>"],
      },
      note: "Once the learner picks. Option or carried-over ids, in plan order; send the whole plan in one call.",
    },
    {
      name: "markDone",
      method: "PATCH",
      path: "/api/study/plan/items/{id}",
      body: {
        done: true,
      },
      note: "A plan item, daily task, scheduled task or carried-over item is done. { done: false } unticks.",
    },
    {
      name: "notToday",
      method: "PATCH",
      path: "/api/study/plan/items/{id}",
      body: {
        deferTo: nextDay(full.date),
      },
      note: "Move an item to a later day (not daily tasks). It comes back as carried over.",
    },
    {
      name: "followUp",
      method: "GET",
      path: "/api/study/items/{id}",
      note:
        "When the learner did (or is about to do) an item: its full detail and pre-filled calls to log the session, " +
        "mark book sections done, set Content Status, or answer an exercise. Works for any id here, including a goal " +
        "resource's itemId.",
    },
    ...full.goals.actions,
  ];
}

export function compactDailyStudyOptions(
  full: DailyStudyOptions,
  goUrl: (id: string) => string,
): CompactDailyStudyOptions {
  const link = (id: string, url: string) => (url.length > COMPACT_LINK_MAX ? goUrl(id) : url);
  const option = ({
    actions: _actions,
    resource,
    section,
    ...rest
  }: StudyOption): CompactStudyOption => ({
    ...rest,
    url: link(rest.id, rest.url),
    resource: resource
      ? {
          id: resource.id,
          title: resource.title,
        }
      : null,
    section: section
      ? {
          id: section.id,
          label: section.label,
        }
      : null,
  });
  const item = ({ actions: _actions, ...rest }: StudyFixedItem): CompactStudyItem => ({
    ...rest,
    url: link(rest.id, rest.url),
  });
  const goal = ({ resources, ...rest }: StudyGoal): CompactStudyGoal => ({
    ...rest,
    resources: resources.map(({ actions: _actions, sections, url: _url, ...r }) => ({
      ...r,
      sectionsTotal: sections.length,
    })),
  });

  const { options, fixed, goals, lineup, ...rest } = full;
  return {
    ...rest,
    detail: "compact",
    actions: compactActions(full),
    goals: {
      main: goals.main ? goal(goals.main) : null,
      subs: goals.subs.map(goal),
    },
    fixed: {
      ...fixed,
      dueSheets: fixed.dueSheets.map(option),
      dailyTasks: fixed.dailyTasks.map(item),
      scheduledToday: fixed.scheduledToday.map(item),
      carriedOver: fixed.carriedOver.map(item),
    },
    options: options.map(option),
    lineup: {
      ...lineup,
      items: lineup.items.map(i => ({
        id: i.id,
        kind: i.kind,
        area: i.area,
        title: i.title,
        done: i.done,
        url: link(i.id, i.url),
        directUrl: i.directUrl,
      })),
    },
  };
}
