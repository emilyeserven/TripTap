import type { GrammarPoint, LearnerGoal } from "@sentence-bank/types";

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  advanceGoals,
  goalProgressDays,
  goalStreakDays,
  grammarPointMatches,
  isAreaOnlyGoal,
  normalizeGoalInput,
  shiftDay,
  unknownGrammarPointIds,
} from "@sentence-bank/types";

const goal: LearnerGoal = {
  id: "g1",
  title: "Finish Genki II chapter 15",
  notes: null,
  learningAreas: ["Grammar"],
  grammarPointIds: ["p-temo"],
  resources: [
    {
      resourceId: "bk1",
      sectionIds: ["ch15"],
    },
  ],
};

const points = [
  {
    id: "p-temo",
    title: "〜ても",
    status: "settled",
    tagId: "tag-temo",
  },
];

test("goalProgressDays counts sessions on an attached resource, tagged exercises and note edits", () => {
  const days = goalProgressDays(goal, points, [
    {
      day: "2026-12-01",
      kind: "reading-session",
      bookmarkId: "bk1",
    },
    {
      day: "2026-12-02",
      kind: "answer-sheet",
      bookmarkId: null,
      grammarTagIds: ["tag-temo"],
    },
    {
      day: "2026-12-03",
      kind: "grammar-note",
      grammarPointId: "p-temo",
    },
    // Not this goal's: another bookmark, another tag, another note.
    {
      day: "2026-11-30",
      kind: "reading-session",
      bookmarkId: "bk2",
    },
    {
      day: "2026-11-29",
      kind: "answer-sheet",
      grammarTagIds: ["tag-other"],
    },
    {
      day: "2026-11-28",
      kind: "grammar-note",
      grammarPointId: "p-other",
    },
  ]);
  assert.deepEqual([...days].sort(), ["2026-12-01", "2026-12-02", "2026-12-03"]);
});

test("goalProgressDays narrows a resource to its attached sections, but a whole-bookmark session still counts", () => {
  const days = goalProgressDays(goal, points, [
    {
      day: "2026-12-01",
      kind: "reading-session",
      bookmarkId: "bk1",
      sectionId: "ch15",
    },
    {
      day: "2026-12-02",
      kind: "reading-session",
      bookmarkId: "bk1",
      sectionId: null,
    },
    // Another chapter of the same book is not this goal's.
    {
      day: "2026-12-03",
      kind: "reading-session",
      bookmarkId: "bk1",
      sectionId: "ch14",
    },
  ]);
  assert.deepEqual([...days].sort(), ["2026-12-01", "2026-12-02"]);
  const wholeBook = {
    ...goal,
    resources: [
      {
        resourceId: "bk1",
        sectionIds: [],
      },
    ],
  };
  assert.ok(
    goalProgressDays(wholeBook, points, [
      {
        day: "2026-12-03",
        kind: "reading-session",
        bookmarkId: "bk1",
        sectionId: "ch14",
      },
    ]).has("2026-12-03"),
  );
});

test("goalProgressDays reads area XP only for a goal with no grammar points or resources", () => {
  const xpDay = {
    day: "2026-12-05",
    kind: "xp",
    learningAreas: ["Grammar" as const],
  };
  const areaOnly = {
    ...goal,
    grammarPointIds: [],
    resources: [],
  };
  assert.equal(isAreaOnlyGoal(areaOnly), true);
  assert.deepEqual([...goalProgressDays(areaOnly, points, [xpDay])], ["2026-12-05"]);
  assert.equal(
    goalProgressDays(
      {
        ...areaOnly,
        learningAreas: ["Listening"],
      },
      points,
      [xpDay],
    ).size,
    0,
  );
  // A goal with its own grammar points or resources ignores area XP.
  assert.equal(isAreaOnlyGoal(goal), false);
  assert.equal(goalProgressDays(goal, points, [xpDay]).size, 0);
});

test("goalStreakDays counts back from today, or from yesterday when today has nothing yet", () => {
  const days = new Set(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]);
  assert.equal(goalStreakDays(days, "2026-12-02"), 4);
  assert.equal(goalStreakDays(days, "2026-12-03"), 4);
  assert.equal(goalStreakDays(days, "2026-12-04"), 0);
  assert.equal(shiftDay("2026-03-01", -1), "2026-02-28");
});

test("advanceGoals archives the main goal and promotes the next; nothing to do with no goals", () => {
  const sub = {
    ...goal,
    id: "g2",
    title: "Next",
  };
  const now = new Date("2026-12-04T10:00:00Z");
  const next = advanceGoals([goal, sub], [], now);
  assert.deepEqual(
    next.goals.map(g => g.id),
    ["g2"],
  );
  assert.equal(next.completedGoals[0].id, "g1");
  assert.equal(next.completedGoals[0].completedAt, now.toISOString());
  assert.equal(advanceGoals([], [], now).archived, null);
});

test("normalizeGoalInput mints ids, trims and dedupes; unknownGrammarPointIds finds dead references", () => {
  const normalized = normalizeGoalInput(
    {
      title: "  Read more  ",
      notes: " ",
      grammarPointIds: ["a", "a"],
      resources: [
        {
          resourceId: "bk1",
          sectionIds: ["s1"],
        },
        {
          resourceId: "bk1",
          sectionIds: ["s2", "s1"],
        },
      ],
    },
    () => "new-id",
  );
  assert.deepEqual(normalized, {
    id: "new-id",
    title: "Read more",
    notes: null,
    learningAreas: [],
    grammarPointIds: ["a"],
    resources: [
      {
        resourceId: "bk1",
        sectionIds: ["s1", "s2"],
      },
    ],
  });
  assert.deepEqual(
    unknownGrammarPointIds(
      [
        {
          title: "x",
          grammarPointIds: ["a", "b"],
        },
      ],
      new Set(["a"]),
    ),
    ["b"],
  );
});

test("grammarPointMatches ignores 〜, case and spacing and needs every word", () => {
  const point = {
    title: "〜ても",
    summary: "Even if",
    tagName: null,
    constructions: [
      {
        id: "c1",
        pattern: "Vて＋も",
        meaning: "even if V",
      },
    ],
  } as unknown as GrammarPoint;
  assert.equal(grammarPointMatches(point, "ても"), true);
  assert.equal(grammarPointMatches(point, "〜ても"), true);
  assert.equal(grammarPointMatches(point, "EVEN if"), true);
  assert.equal(grammarPointMatches(point, "ても although"), false);
  assert.equal(grammarPointMatches(point, "  "), true);
});
