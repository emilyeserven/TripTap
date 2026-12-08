import type { StartSettings, StartSuggestion } from "@sentence-bank/types";

import assert from "node:assert/strict";
import { test } from "node:test";

import { commitPlan, StudyPlanError, updatePlanItem } from "@sentence-bank/types";

const TODAY = "2026-12-04";

const pick = (id: string): StartSuggestion => ({
  id,
  kind: "area",
  area: "Reading",
  title: `Do ${id}`,
  description: null,
  to: "/reading-sessions/new",
  resourceId: "bk1",
});

const pool = [pick("section-a"), pick("section-b"), pick("due-q1")];

function settings(over: Partial<StartSettings> = {}): StartSettings {
  return {
    favoriteResourceIds: [],
    lineup: null,
    deferred: [],
    dailyTasks: [],
    dailyTaskDone: null,
    scheduledTasks: [],
    ...over,
  };
}

const item = (id: string, done = false) => ({
  id,
  kind: "area" as const,
  area: null,
  title: id,
  description: null,
  to: "/my-writing",
  done,
});

const status = (fn: () => unknown): number | null => {
  try {
    fn();
    return null;
  } catch (err) {
    return err instanceof StudyPlanError ? err.statusCode : -1;
  }
};

test("commitPlan appends picks in order, skips ones already planned, and refuses unknown ids", () => {
  const { patch, added } = commitPlan(
    settings({
      lineup: {
        date: TODAY,
        items: [item("section-a")],
        exclusions: {
          mediaTypes: [],
          sessionTypes: [],
          learningAreas: [],
        },
      },
    }),
    pool,
    {
      optionIds: ["due-q1", "section-a", "section-b"],
    },
    TODAY,
  );
  assert.deepEqual(
    patch.lineup?.items.map(i => i.id),
    ["section-a", "due-q1", "section-b"],
  );
  assert.deepEqual(added, ["due-q1", "section-b"]);
  assert.equal(patch.lineup?.items[1].done, false);
  assert.equal(
    status(() =>
      commitPlan(
        settings(),
        pool,
        {
          optionIds: ["section-a", "nope"],
        },
        TODAY,
      ),
    ),
    400,
  );
});

test("commitPlan takes carried-over items off the deferred list and harvests a stale day first", () => {
  const { patch } = commitPlan(
    settings({
      lineup: {
        date: "2026-12-03",
        items: [item("old-done", true), item("old-open")],
        exclusions: {
          mediaTypes: ["Book"],
          sessionTypes: [],
          learningAreas: [],
        },
      },
      deferred: [
        {
          ...item("later"),
          deferredTo: TODAY,
        },
        {
          ...item("future"),
          deferredTo: "2026-12-09",
        },
      ],
    }),
    pool,
    {
      optionIds: ["later"],
    },
    TODAY,
  );
  assert.deepEqual(
    patch.lineup?.items.map(i => i.id),
    ["later"],
  );
  // Yesterday's exclusions don't carry into a new day.
  assert.deepEqual(patch.lineup?.exclusions.mediaTypes, []);
  assert.deepEqual(
    patch.deferred?.map(d => [d.id, d.deferredTo]),
    [
      ["future", "2026-12-09"],
      ["old-open", TODAY],
    ],
  );
});

test("updatePlanItem ticks and defers plan items, ticks daily tasks, reschedules scheduled ones", () => {
  const base = settings({
    lineup: {
      date: TODAY,
      items: [item("p1"), item("p2")],
      exclusions: {
        mediaTypes: [],
        sessionTypes: [],
        learningAreas: [],
      },
    },
    dailyTasks: [
      {
        id: "task-1",
        resourceId: "bk1",
        resourceTitle: "Flashcards",
        label: null,
        area: null,
      },
    ],
    scheduledTasks: [
      {
        id: "sched-1",
        date: TODAY,
        label: "Sheet",
        target: {
          kind: "question-sheet",
          questionSheetId: "q1",
          title: null,
          partId: null,
        },
        done: false,
      },
    ],
  } as Partial<StartSettings>);

  const ticked = updatePlanItem(
    base,
    "p1",
    {
      done: true,
    },
    TODAY,
  );
  assert.deepEqual(
    ticked.lineup?.items.map(i => i.done),
    [true, false],
  );

  const deferred = updatePlanItem(
    base,
    "p2",
    {
      deferTo: "2026-12-05",
    },
    TODAY,
  );
  assert.deepEqual(
    deferred.lineup?.items.map(i => i.id),
    ["p1"],
  );
  assert.deepEqual(
    deferred.deferred?.map(d => [d.id, d.deferredTo]),
    [["p2", "2026-12-05"]],
  );

  assert.deepEqual(
    updatePlanItem(
      base,
      "task-1",
      {
        done: true,
      },
      TODAY,
    ).dailyTaskDone,
    {
      date: TODAY,
      doneIds: ["task-1"],
    },
  );
  assert.equal(
    status(() =>
      updatePlanItem(
        base,
        "task-1",
        {
          deferTo: "2026-12-05",
        },
        TODAY,
      ),
    ),
    400,
  );

  const moved = updatePlanItem(
    base,
    "sched-1",
    {
      deferTo: "2026-12-06",
    },
    TODAY,
  );
  assert.equal(moved.scheduledTasks?.[0].date, "2026-12-06");

  assert.equal(
    status(() =>
      updatePlanItem(
        base,
        "p1",
        {
          deferTo: TODAY,
        },
        TODAY,
      ),
    ),
    400,
  );
  assert.equal(
    status(() => updatePlanItem(base, "p1", {}, TODAY)),
    400,
  );
  assert.equal(
    status(() =>
      updatePlanItem(
        base,
        "ghost",
        {
          done: true,
        },
        TODAY,
      ),
    ),
    404,
  );
});
