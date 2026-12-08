/**
 * The write side of the LLM study API: committing chosen options to today's plan, and ticking or
 * deferring one item. Pure functions over {@link StartSettings}, mirroring what the Today page does
 * with its "+", checkbox and "Not today" controls, so a plan built from the chat is indistinguishable
 * from one built by hand.
 *
 * Frontend analogy: reducers. Each takes the stored state plus an action and returns the patch to
 * save; the middleware is just the thunk that loads, applies and persists.
 */

import type { StartSuggestion } from "./start-plan.js";
import type {
  DailyLineup,
  DeferredLineupItem,
  LineupExclusions,
  LineupItem,
  StartSettings,
  UpdateStartSettingsInput,
} from "./start.js";

/** `POST /api/study/plan`. */
export interface CommitStudyPlanInput {
  /** Option ids from daily-options (`options`, `fixed.dueSheets` or `fixed.carriedOver`), in plan order. */
  optionIds: string[];
  /** Replace today's exclusions before ranking (e.g. no books today). Omit to keep the current ones. */
  exclusions?: LineupExclusions;
  /** True to replace today's plan with these items; default appends, skipping ones already in it. */
  replace?: boolean;
}

/** `PATCH /api/study/plan/items/:id`. */
export interface UpdateStudyPlanItemInput {
  /** Tick (true) or untick (false). */
  done?: boolean;
  /** "Not today": move the item to this day (YYYY-MM-DD, after today). */
  deferTo?: string;
}

/** A plan write the API refuses, with the status it maps to. */
export class StudyPlanError extends Error {
  constructor(
    message: string,
    readonly statusCode: 400 | 404,
  ) {
    super(message);
  }
}

const NO_EXCLUSIONS: LineupExclusions = {
  mediaTypes: [],
  sessionTypes: [],
  learningAreas: [],
  complexityMin: null,
  complexityMax: null,
};

/** The stored lineup when it's `today`'s, otherwise an empty one for `today`. */
export function lineupFor(settings: StartSettings, today: string): DailyLineup {
  const stored = settings.lineup;
  if (stored && stored.date === today) return stored;
  return {
    date: today,
    items: [],
    exclusions: NO_EXCLUSIONS,
  };
}

/**
 * When the stored lineup is from an earlier day, its unfinished items move to the deferred list for
 * `today` (the Today page's rollover harvest), so nothing the learner planned silently disappears.
 */
export function harvestStaleLineup(settings: StartSettings, today: string): DeferredLineupItem[] {
  const stored = settings.lineup;
  if (!stored || stored.date >= today) return settings.deferred;
  const known = new Set(settings.deferred.map(d => d.id));
  return [
    ...settings.deferred,
    ...stored.items
      .filter(item => !item.done && !known.has(item.id))
      .map(item => toDeferredItem(item, today)),
  ];
}

/** Snapshot a ranked suggestion into a not-yet-done plan item. */
export function suggestionToPlanItem(s: StartSuggestion): LineupItem {
  return {
    id: s.id,
    kind: s.kind,
    area: s.area,
    title: s.title,
    description: s.description,
    to: s.to,
    ...(s.params
      ? {
          params: s.params,
        }
      : {}),
    ...(s.search
      ? {
          search: s.search,
        }
      : {}),
    ...(s.resourceId
      ? {
          resourceId: s.resourceId,
        }
      : {}),
    ...(s.sectionId
      ? {
          sectionId: s.sectionId,
        }
      : {}),
    done: false,
  };
}

export function toDeferredItem(item: LineupItem, deferredTo: string): DeferredLineupItem {
  return {
    ...item,
    done: false,
    deferredTo,
  };
}

export function fromDeferredItem(item: DeferredLineupItem): LineupItem {
  const { deferredTo: _deferredTo, ...rest } = item;
  return {
    ...rest,
    done: false,
  };
}

/**
 * Commit chosen option ids to today's plan. Ids resolve against the ranked `pool` (built with the
 * same exclusions) and the carried-over items whose day has come; a carried-over item leaves the
 * deferred list as it joins the plan. Unknown ids are refused together rather than half-applied.
 */
export function commitPlan(
  settings: StartSettings,
  pool: StartSuggestion[],
  input: CommitStudyPlanInput,
  today: string,
): { patch: UpdateStartSettingsInput; added: string[] } {
  const deferred = harvestStaleLineup(settings, today);
  const current = lineupFor(settings, today);
  const base: DailyLineup = {
    date: today,
    items: input.replace ? [] : current.items,
    exclusions: input.exclusions ?? current.exclusions,
  };
  const byId = new Map(pool.map(s => [s.id, s]));
  const carried = new Map(deferred.filter(d => d.deferredTo <= today).map(d => [d.id, d]));
  const unknown = input.optionIds.filter(id => !byId.has(id) && !carried.has(id));
  if (unknown.length > 0) {
    throw new StudyPlanError(
      `Unknown option ids: ${unknown.join(", ")}. Use ids from the latest GET /api/study/daily-options.`,
      400,
    );
  }
  const items = [...base.items];
  const added: string[] = [];
  const takenFromDeferred = new Set<string>();
  for (const id of input.optionIds) {
    if (items.some(item => item.id === id)) continue;
    const fromPool = byId.get(id);
    const fromCarried = carried.get(id);
    items.push(
      fromPool
        ? suggestionToPlanItem(fromPool)
        : fromDeferredItem(fromCarried as DeferredLineupItem),
    );
    if (fromCarried) takenFromDeferred.add(id);
    added.push(id);
  }
  return {
    patch: {
      lineup: {
        ...base,
        items,
      },
      deferred: deferred.filter(d => !takenFromDeferred.has(d.id)),
    },
    added,
  };
}

function checkDeferDate(deferTo: string, today: string): void {
  if (deferTo <= today) throw new StudyPlanError(`deferTo must be after today (${today}).`, 400);
}

/**
 * Tick or defer one item, found by id among (in order) today's plan, the daily tasks, today's
 * scheduled tasks and the carried-over items. Returns the settings patch. 404 for an unknown id.
 *
 * - Plan item: `done` sets it; `deferTo` moves it off today onto the deferred list.
 * - Daily task: `done` checks it off for today; it recurs, so it can't be deferred (400).
 * - Scheduled task: `done` sets it; `deferTo` reschedules it.
 * - Carried-over item: `deferTo` pushes it later; `done: true` drops it as finished.
 */
export function updatePlanItem(
  settings: StartSettings,
  id: string,
  input: UpdateStudyPlanItemInput,
  today: string,
): UpdateStartSettingsInput {
  if (input.done === undefined && input.deferTo === undefined) {
    throw new StudyPlanError("Send done or deferTo.", 400);
  }
  if (input.deferTo !== undefined) checkDeferDate(input.deferTo, today);
  const deferred = harvestStaleLineup(settings, today);
  const lineup = lineupFor(settings, today);

  const planItem = lineup.items.find(item => item.id === id);
  if (planItem) {
    if (input.deferTo !== undefined) {
      return {
        lineup: {
          ...lineup,
          items: lineup.items.filter(item => item.id !== id),
        },
        deferred: [...deferred.filter(d => d.id !== id), toDeferredItem(planItem, input.deferTo)],
      };
    }
    return {
      lineup: {
        ...lineup,
        items: lineup.items.map(item =>
          item.id === id
            ? {
                ...item,
                done: input.done as boolean,
              }
            : item,
        ),
      },
      ...(deferred !== settings.deferred
        ? {
            deferred,
          }
        : {}),
    };
  }

  if (settings.dailyTasks.some(task => task.id === id)) {
    if (input.deferTo !== undefined) {
      throw new StudyPlanError(
        "A daily task recurs every day, so it can't be deferred. Leave it unticked.",
        400,
      );
    }
    const doneIds = settings.dailyTaskDone?.date === today ? settings.dailyTaskDone.doneIds : [];
    return {
      dailyTaskDone: {
        date: today,
        doneIds: input.done
          ? [...new Set([...doneIds, id])]
          : doneIds.filter(doneId => doneId !== id),
      },
    };
  }

  const scheduled = settings.scheduledTasks.find(task => task.id === id && task.date === today);
  if (scheduled) {
    return {
      scheduledTasks: settings.scheduledTasks.map(task =>
        task.id === id
          ? {
              ...task,
              ...(input.deferTo !== undefined
                ? {
                    date: input.deferTo,
                    done: false,
                  }
                : {
                    done: input.done as boolean,
                  }),
            }
          : task,
      ),
    };
  }

  const carried = deferred.find(d => d.id === id && d.deferredTo <= today);
  if (carried) {
    if (input.deferTo !== undefined) {
      return {
        deferred: deferred.map(d =>
          d.id === id
            ? {
                ...d,
                deferredTo: input.deferTo as string,
              }
            : d,
        ),
      };
    }
    return {
      deferred: input.done ? deferred.filter(d => d.id !== id) : deferred,
    };
  }

  throw new StudyPlanError(
    `No item ${id} in today's plan, daily tasks, scheduled tasks or carried-over items.`,
    404,
  );
}
