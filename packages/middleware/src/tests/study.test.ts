import type {
  AnswerSheet,
  AnswerSheetEntry,
  BookmarkResource,
  BookmarkSectionMatch,
  QuestionSheet,
  StartSettings,
  StudyOptionsInput,
  XpSummary,
} from "@sentence-bank/types";

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildDailyStudyOptions,
  calendarDateAt,
  compactDailyStudyOptions,
  COMPACT_LINK_MAX,
  LEARNING_AREAS,
  normalizeBaseUrl,
  studyItemFollowUp,
  studyUrl,
} from "@sentence-bank/types";

import { buildApp } from "@/app";
import { withFeedback } from "@/services/study-plan/answer";
import { isLoggedStudyPath, isPreviewQuery, parsePayload } from "@/services/study-plan/log";

const NOW = new Date("2026-12-03T21:00:00Z");

function summary(xp: Partial<Record<string, number>>): XpSummary {
  const areas = LEARNING_AREAS.map(area => ({
    area,
    xp: xp[area] ?? 100,
    byFeature: {},
  }));
  return {
    totalXp: 0,
    areas,
    recent: {
      days: 7,
      totalXp: 0,
      areas: [],
    },
    today: {
      totalXp: 12,
      areas: [],
    },
    yesterday: {
      totalXp: 0,
      areas: [],
    },
    dailyAreas: [],
    streak: null,
  };
}

const book: BookmarkResource = {
  id: "bk1",
  title: "Genki II",
  url: "https://example.com/genki",
  website: null,
  runtimeSeconds: null,
  mediaType: "Book",
  complexity: null,
  progress: {
    current: 3,
    total: 10,
    percent: 30,
    label: "3 of 10",
  },
  favorite: false,
  contentStatus: "reading",
  tagIds: ["t-reading"],
  imageUrl: null,
};

const chapter: BookmarkSectionMatch = {
  bookmarkId: "bk1",
  bookmarkTitle: "Genki II",
  bookmarkUrl: "https://example.com/genki",
  imageUrl: null,
  mediaType: "Book",
  tagIds: ["t-reading"],
  section: {
    id: "ch15",
    label: "Chapter 15",
    type: "page",
    startValue: "100",
    endValue: null,
    completed: false,
  },
};

const emptySettings: StartSettings = {
  favoriteResourceIds: ["bk1"],
  lineup: null,
  deferred: [],
  dailyTasks: [],
  dailyTaskDone: null,
  scheduledTasks: [],
};

function input(over: Partial<StudyOptionsInput> = {}): StudyOptionsInput {
  return {
    date: "2026-12-03",
    summary: summary({
      Reading: 0,
    }),
    profile: {
      goals: [],
      completedGoals: [],
      dailyXpGoal: 50,
      dayStartHour: 0,
    },
    areaTags: {
      Reading: {
        id: "t-reading",
        name: "Reading",
      },
    },
    sections: [chapter],
    resources: [book],
    resourcesById: {
      bk1: book,
    },
    startSettings: emptySettings,
    baseUrl: "https://triptap.example",
    limit: 20,
    now: NOW,
    ...over,
  };
}

test("buildDailyStudyOptions turns a section pick into an option with reasons, a link and write-back actions", () => {
  const day = buildDailyStudyOptions(input(), NOW);
  const option = day.options.find(o => o.id === "section-ch15");
  assert.ok(option, "the chapter is offered");
  assert.equal(option.area, "Reading");
  assert.equal(option.sessionType, "reading");
  assert.deepEqual(
    option.reasons.map(r => r.code),
    ["lowest-area", "basket", "started", "content-status"],
  );
  assert.equal(option.resource?.contentStatus, "reading");
  assert.equal(option.section?.label, "Chapter 15");
  assert.ok(option.url.startsWith("https://triptap.example/reading-sessions/new?"));
  const names = option.actions.map(a => a.name);
  assert.deepEqual(names, [
    "addToPlan",
    "logSession",
    "readingState",
    "markSectionDone",
    "markSectionsDoneUpTo",
    "setContentStatus",
  ]);
  const markDone = option.actions.find(a => a.name === "markSectionDone");
  assert.equal(markDone?.path, "/api/bookmarks/bk1/sections/ch15");
  assert.equal(day.status.lowestArea, "Reading");
  assert.equal(day.status.todayXp, 12);
});

test("buildDailyStudyOptions keeps goals separate from options and warns when none is set", () => {
  const day = buildDailyStudyOptions(input(), NOW);
  assert.equal(day.goals.main, null);
  assert.equal(day.goalStatus.noGoal, true);
  assert.ok(day.signals.some(s => s.code === "no-goal"));
});

test("buildDailyStudyOptions uses today's stored lineup and ignores a stale one", () => {
  const lineup = {
    date: "2026-12-02",
    items: [],
    exclusions: {
      mediaTypes: [],
      sessionTypes: [],
      learningAreas: [],
    },
  };
  const stale = buildDailyStudyOptions(
    input({
      startSettings: {
        ...emptySettings,
        lineup,
      },
    }),
    NOW,
  );
  assert.equal(stale.lineup.date, "2026-12-03");
  const excluded = buildDailyStudyOptions(
    input({
      startSettings: {
        ...emptySettings,
        lineup: {
          ...lineup,
          date: "2026-12-03",
          exclusions: {
            ...lineup.exclusions,
            mediaTypes: ["Book"],
          },
        },
      },
    }),
    NOW,
  );
  assert.equal(
    excluded.options.some(o => o.id === "section-ch15"),
    false,
  );
});

function dueSheet(id: string, title: string): QuestionSheet {
  return {
    id,
    title,
    notes: null,
    page: null,
    bookmarkId: null,
    bookmarkTitle: null,
    bookmarkUrl: null,
    sections: [],
    dueDate: "2026-12-05T00:00:00Z",
    firstQuestionNumber: 1,
    learningAreas: ["Writing"],
    grammarTerms: [],
    dailyQuestionEnabled: false,
    layout: "list",
    questions: [],
    grid: null,
    createdAt: "2026-11-20T00:00:00Z",
    updatedAt: "2026-11-20T00:00:00Z",
  };
}

test("buildDailyStudyOptions leaves a due sheet out of the due list once it has any attempt", () => {
  // An undated, empty attempt still counts.
  const attempt: AnswerSheet = {
    id: "as1",
    questionSheetId: "qs-started",
    title: null,
    date: null,
    entries: [],
    hiddenPartIds: null,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  };
  const day = buildDailyStudyOptions(
    input({
      questionSheets: [
        dueSheet("qs-started", "Started sheet"),
        dueSheet("qs-new", "Untouched sheet"),
      ],
      answerSheets: [attempt],
    }),
    NOW,
  );
  assert.deepEqual(
    day.fixed.dueSheets.map(o => o.id),
    ["due-qs-new"],
  );
});

test("directUrl links each item in its own app, most specific first, or null when it lives in TripTap", () => {
  const lesson = "https://app.renshuu.org/lesson/c/abc";
  const day = buildDailyStudyOptions(
    input({
      questionSheets: [
        {
          ...dueSheet("qs-bunpro", "Bunpro worksheet"),
          bookmarkUrl: "https://bunpro.jp/decks/n4",
        },
        dueSheet("qs-plain", "Plain sheet"),
      ],
      startSettings: {
        ...emptySettings,
        dailyTasks: [
          {
            id: "task-1",
            resourceId: "bk1",
            resourceTitle: "Genki II",
            label: null,
            area: "Reading",
          },
        ],
        scheduledTasks: [
          {
            id: "sched-1",
            date: "2026-12-03",
            label: null,
            target: {
              kind: "question-sheet",
              questionSheetId: "qs-plain",
              title: "Plain sheet",
              partId: null,
            },
            done: false,
          },
        ],
      },
    }),
    NOW,
  );
  // A section with no link of its own falls back to the bookmark's.
  assert.equal(
    day.options.find(o => o.id === "section-ch15")?.directUrl,
    "https://example.com/genki",
  );
  assert.equal(day.fixed.dailyTasks[0].directUrl, "https://example.com/genki");
  assert.equal(
    day.fixed.dueSheets.find(o => o.id === "due-qs-bunpro")?.directUrl,
    "https://bunpro.jp/decks/n4",
  );
  assert.equal(day.fixed.dueSheets.find(o => o.id === "due-qs-plain")?.directUrl, null);
  assert.equal(
    day.fixed.scheduledToday[0].directUrl,
    null,
    "an exercise with no textbook bookmark",
  );

  // A section's own link wins over the bookmark's.
  const withLesson = buildDailyStudyOptions(
    input({
      sections: [
        {
          ...chapter,
          section: {
            ...chapter.section,
            url: lesson,
          },
        },
      ],
    }),
    NOW,
  );
  const option = withLesson.options.find(o => o.id === "section-ch15");
  assert.equal(option?.directUrl, lesson);
  assert.equal(
    studyItemFollowUp(
      input({
        sections: [
          {
            ...chapter,
            section: {
              ...chapter.section,
              url: lesson,
            },
          },
        ],
      }),
      "section-ch15",
    )?.directUrl,
    lesson,
  );

  // The compact shape shortens `url` but never `directUrl`.
  const go = (id: string) => `https://triptap.example/api/study/go/${id}`;
  const compact = compactDailyStudyOptions(withLesson, go);
  const compactOption = compact.options.find(o => o.id === "section-ch15");
  assert.equal(compactOption?.url, go("section-ch15"));
  assert.equal(compactOption?.directUrl, lesson);
});

test("buildDailyStudyOptions resolves goals with grammar points, resource sections and the 5-day streak", () => {
  const main = {
    id: "g1",
    title: "Finish Genki II chapter 15",
    notes: null,
    learningAreas: ["Grammar" as const],
    grammarPointIds: ["p-temo", "p-gone"],
    resources: [
      {
        resourceId: "bk1",
        sectionIds: [],
      },
    ],
  };
  const sub = {
    ...main,
    id: "g2",
    title: "Keigo basics",
    grammarPointIds: [],
    resources: [],
  };
  const days = ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"];
  const day = buildDailyStudyOptions(
    input({
      profile: {
        goals: [main, sub],
        completedGoals: [],
        dailyXpGoal: 50,
        dayStartHour: 0,
      },
      grammarPoints: [
        {
          id: "p-temo",
          title: "〜ても",
          status: "settled",
          tagId: "tag-temo",
        },
      ],
      goalActivity: days.map(d => ({
        day: d,
        kind: "reading-session",
        bookmarkId: "bk1",
      })),
    }),
    NOW,
  );

  assert.equal(day.goals.main?.role, "main");
  assert.deepEqual(
    day.goals.main?.grammarPoints.map(p => [p.id, p.title]),
    [
      ["p-temo", "〜ても"],
      ["p-gone", null],
    ],
  );
  const resource = day.goals.main?.resources[0];
  assert.equal(resource?.title, "Genki II");
  assert.deepEqual(
    resource?.sections.map(s => s.id),
    ["ch15"],
  );
  assert.equal(resource?.nextSectionId, "ch15");
  assert.ok(resource?.actions.some(a => a.name === "markSectionDone"));
  assert.deepEqual(
    day.goals.subs.map(g => g.role),
    ["sub"],
  );
  assert.deepEqual(
    day.goals.actions.map(a => a.name),
    ["setGoals", "advanceGoal", "searchGrammarPoints"],
  );

  assert.deepEqual(day.goalStatus, {
    noGoal: false,
    streakDays: 5,
    streakReached: true,
    progressToday: true,
    next: {
      id: "g2",
      title: "Keigo basics",
    },
  });
  assert.ok(day.signals.some(s => s.code === "goal-streak"));
  assert.ok(!day.signals.some(s => s.code === "no-goal"));
});

test("buildDailyStudyOptions gives options addToPlan and plan items markDone/notToday with links", () => {
  const day = buildDailyStudyOptions(
    input({
      startSettings: {
        ...emptySettings,
        lineup: {
          date: "2026-12-03",
          items: [
            {
              id: "custom-1",
              kind: "custom",
              area: null,
              title: "Write a diary entry",
              description: null,
              to: "/my-writing",
              done: false,
            },
          ],
          exclusions: {
            mediaTypes: [],
            sessionTypes: [],
            learningAreas: [],
          },
        },
      },
    }),
    NOW,
  );
  const add = day.options[0].actions.find(a => a.name === "addToPlan");
  assert.deepEqual(add?.body, {
    optionIds: [day.options[0].id],
  });
  const planned = day.lineup.items[0];
  assert.equal(planned.url, "https://triptap.example/my-writing");
  const notToday = planned.actions.find(a => a.name === "notToday");
  assert.equal(notToday?.path, "/api/study/plan/items/custom-1");
  assert.deepEqual(notToday?.body, {
    deferTo: "2026-12-04",
  });
});

const plannedWriting: StartSettings = {
  ...emptySettings,
  lineup: {
    date: "2026-12-03",
    items: [
      {
        id: "planned-read",
        kind: "area",
        area: "Reading",
        title: "Read Chapter 15",
        description: null,
        to: "/reading-sessions/new",
        search: {
          bookmarkId: "bk1",
          bookmarkTitle: "Genki II",
          bookmarkUrl: `https://example.com/genki?ref=${"x".repeat(120)}`,
        },
        resourceId: "bk1",
        sectionId: "ch15",
        done: false,
      },
    ],
    exclusions: {
      mediaTypes: [],
      sessionTypes: [],
      learningAreas: [],
    },
  },
};

test("compactDailyStudyOptions lists calls once, drops per-item actions and shortens long links", () => {
  const full = buildDailyStudyOptions(
    input({
      startSettings: plannedWriting,
    }),
    NOW,
  );
  const go = (id: string) => `https://triptap.example/api/study/go/${id}?tzOffsetMinutes=300`;
  const day = compactDailyStudyOptions(full, go);
  assert.equal(full.detail, "full");
  assert.equal(day.detail, "compact");
  assert.equal(day.options.length, full.options.length, "every option is kept");
  assert.deepEqual(
    day.actions.map(a => a.name),
    [
      "addToPlan",
      "markDone",
      "notToday",
      "followUp",
      "setGoals",
      "advanceGoal",
      "searchGrammarPoints",
    ],
  );
  for (const o of day.options) {
    assert.ok(!("actions" in o));
    assert.ok(o.url.length <= COMPACT_LINK_MAX || o.url === go(o.id));
  }
  const planned = day.lineup.items[0];
  assert.ok(!("actions" in planned));
  assert.equal(planned.url, go("planned-read"), "the long reading link becomes a go link");
  assert.ok(JSON.stringify(day).length < JSON.stringify(full).length);
});

test("studyItemFollowUp resolves plan items, options and goal resources with their pre-filled calls", () => {
  const planned = studyItemFollowUp(
    input({
      startSettings: plannedWriting,
    }),
    "planned-read",
  );
  assert.equal(planned?.source, "lineup");
  assert.equal(planned?.done, false);
  assert.equal(planned?.section?.startValue, "100");
  assert.equal(planned?.resource?.contentStatus, "reading");
  assert.ok(planned?.url?.startsWith("https://triptap.example/reading-sessions/new?"));
  assert.deepEqual(
    planned?.actions.map(a => a.name),
    [
      "markDone",
      "notToday",
      "logSession",
      "readingState",
      "markSectionDone",
      "markSectionsDoneUpTo",
      "setContentStatus",
    ],
  );

  const option = studyItemFollowUp(input(), "section-ch15");
  assert.equal(option?.source, "option");
  assert.equal(option?.done, null);
  assert.equal(option?.actions[0].name, "addToPlan");

  const goalResource = studyItemFollowUp(
    input({
      profile: {
        goals: [
          {
            id: "g1",
            title: "Finish chapter 15",
            notes: null,
            learningAreas: ["Reading"],
            grammarPointIds: [],
            resources: [
              {
                resourceId: "bk1",
                sectionIds: ["ch15"],
              },
            ],
          },
        ],
        completedGoals: [],
        dailyXpGoal: 50,
        dayStartHour: 0,
      },
    }),
    "goal-resource-bk1",
  );
  assert.equal(goalResource?.source, "goal-resource");
  assert.equal(goalResource?.url, "https://example.com/genki");
  assert.ok(goalResource?.actions.some(a => a.name === "markSectionDone"));

  assert.equal(studyItemFollowUp(input(), "nope"), null);
});

test("buildDailyStudyOptions builds paths from the ranked options", () => {
  const day = buildDailyStudyOptions(input(), NOW);
  assert.equal(day.paths[0].id, "light-day");
  const neglected = day.paths.find(p => p.id === "neglected-area");
  assert.ok(neglected?.optionIds.includes("section-ch15"));
});

test("studyUrl fills params and JSON-quotes search values that parse as JSON", () => {
  assert.equal(
    studyUrl("https://x", "/exercises/$id", {
      id: "a b",
    }),
    "https://x/exercises/a%20b",
  );
  const url = new URL(
    studyUrl("https://x", "/reading-sessions/new", undefined, {
      title: "Genki",
      section: '{"id":"ch15"}',
    }),
  );
  assert.equal(url.searchParams.get("title"), "Genki");
  assert.equal(url.searchParams.get("section"), JSON.stringify('{"id":"ch15"}'));
});

test("calendarDateAt and normalizeBaseUrl", () => {
  assert.equal(calendarDateAt(new Date("2026-12-04T02:00:00Z"), 300), "2026-12-03");
  assert.equal(normalizeBaseUrl(" https://x.ts.net/ "), "https://x.ts.net");
  assert.equal(normalizeBaseUrl(null), "");
});

test("isPreviewQuery spots the LLM log page's dry runs", () => {
  assert.equal(isPreviewQuery("tzOffsetMinutes=300&preview=true"), true);
  assert.equal(isPreviewQuery("preview=false"), false);
  assert.equal(isPreviewQuery(undefined), false);
});

test("isLoggedStudyPath logs study and bookmark write-back calls, not the log itself or other routes", () => {
  assert.equal(isLoggedStudyPath("/api/study/daily-options"), true);
  assert.equal(isLoggedStudyPath("/api/bookmarks/bk1/sections/ch15"), true);
  assert.equal(isLoggedStudyPath("/api/bookmarks/bk1/reading"), true);
  assert.equal(isLoggedStudyPath("/api/study/log"), false);
  assert.equal(isLoggedStudyPath("/api/bookmarks/sections"), false);
  assert.equal(isLoggedStudyPath("/api/sentences"), false);
  assert.deepEqual(parsePayload('{"a":1}'), {
    a: 1,
  });
  assert.equal(parsePayload("plain"), "plain");
});

test("withFeedback stores feedback as the answered entry's correction", () => {
  const entries: AnswerSheetEntry[] = [
    {
      slotId: "s1",
      value: "たべます",
      correct: null,
      correction: null,
      reasoning: null,
      intendedMeaning: null,
      actualMeaning: null,
      marks: null,
    },
  ];
  const [entry] = withFeedback(entries, "s1", {
    correct: false,
    correction: "食べました",
    reasoning: "Past tense",
  });
  assert.equal(entry.correct, false);
  assert.equal(entry.correction, "食べました");
  assert.equal(entry.reasoning, "Past tense");
  assert.equal(withFeedback(entries, "s1", undefined), entries);
});

async function statusOf(
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  payload?: Record<string, unknown>,
) {
  const app = await buildApp();
  const res = await app.inject({
    method,
    url,
    ...(payload
      ? {
          payload,
        }
      : {}),
  });
  await app.close();
  return res.statusCode;
}

test("study and bookmark write-back routes validate their input", async () => {
  assert.equal(await statusOf("GET", "/api/study/daily-options?date=tomorrow"), 400);
  assert.equal(await statusOf("GET", "/api/study/daily-options?renshuu=maybe"), 400);
  assert.equal(await statusOf("GET", "/api/study/daily-options?verbose=maybe"), 400);
  assert.equal(await statusOf("GET", "/api/study/daily-options?preview=maybe"), 400);
  assert.equal(await statusOf("GET", "/api/study/items/x?date=tomorrow"), 400);
  assert.equal(await statusOf("GET", "/api/study/go/x?tzOffsetMinutes=nope"), 400);
  assert.equal(
    await statusOf("POST", "/api/study/daily-question/answer", {
      questionSheetId: "not-a-uuid",
      slotId: "s1",
      value: "x",
    }),
    400,
  );
  assert.equal(
    await statusOf("POST", "/api/study/daily-question/answer", {
      questionSheetId: "11111111-1111-4111-8111-111111111111",
      slotId: "s1",
      value: "x",
      feedback: {},
    }),
    400,
  );
  assert.equal(await statusOf("PATCH", "/api/bookmarks/bk1/sections/ch15", {}), 400);
  assert.equal(
    await statusOf("PATCH", "/api/bookmarks/bk1/sections", {
      ids: [],
    }),
    400,
  );
  assert.equal(
    await statusOf("PUT", "/api/bookmarks/bk1/progress/progress", {
      total: 3,
    }),
    400,
  );
  assert.equal(await statusOf("PUT", "/api/bookmarks/bk1/choices/content-status", {}), 400);
  assert.equal(
    await statusOf("PATCH", "/api/settings/study", {
      publicBaseUrl: ["x", "y"],
    }),
    400,
  );
  const goal = (title: string) => ({
    title,
  });
  assert.equal(
    await statusOf("PUT", "/api/study/goals", {
      goals: [goal("a"), goal("b"), goal("c"), goal("d")],
    }),
    400,
  );
  assert.equal(
    await statusOf("PUT", "/api/study/goals", {
      goals: [
        {
          grammarPointIds: [],
        },
      ],
    }),
    400,
  );
  assert.equal(
    await statusOf("PUT", "/api/study/goals", {
      goals: [
        {
          title: "x",
          resources: [
            {
              sectionIds: ["s1"],
            },
          ],
        },
      ],
    }),
    400,
  );
  assert.equal(await statusOf("GET", "/api/grammar-points?q=" + "x".repeat(201)), 400);
  assert.equal(
    await statusOf("POST", "/api/study/plan", {
      optionIds: [],
    }),
    400,
  );
  assert.equal(await statusOf("POST", "/api/study/plan", {}), 400);
  assert.equal(await statusOf("PATCH", "/api/study/plan/items/p1", {}), 400);
  assert.equal(
    await statusOf("PATCH", "/api/study/plan/items/p1", {
      deferTo: "tomorrow",
    }),
    400,
  );
  assert.equal(await statusOf("GET", "/api/study/sheets/not-a-uuid/slots"), 400);
  assert.equal(
    await statusOf("POST", "/api/study/answer", {
      questionSheetId: "not-a-uuid",
      slotId: "s1",
      value: "x",
    }),
    400,
  );
});
