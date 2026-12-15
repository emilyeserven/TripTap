import type { OcrSettings } from "@sentence-bank/types";

import assert from "node:assert/strict";
import { test } from "node:test";

import { XP_RATE_KEYS } from "@sentence-bank/types";

import { buildApp } from "@/app";
import {
  parseDailyLineup,
  parseDailyTaskDone,
  parseDailyTasks,
  parseDeferredItems,
  parseFavoriteResourceIds,
  parseHiddenAttentionItems,
  parseHiddenAttentionKinds,
  parseScheduledTasks,
  serializeSource,
  serializeTagMap,
} from "@/services/settings";

// The schema-validation test runs without a database. The persist → masked-read → clear round-trip
// needs a live Postgres, so it is gated behind RUN_DB_TESTS.

test("PATCH /api/settings/ocr rejects a non-string key value", async () => {
  const app = await buildApp();
  // An object can't be coerced to `string | null`, so schema validation rejects it before the
  // handler runs — no database needed.
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/ocr",
    payload: {
      ocrSpaceApiKey: {
        nested: true,
      },
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/renshuu validates the study fields", async () => {
  const app = await buildApp();
  for (const payload of [
    {
      dailyVocabTarget: -1,
    },
    {
      dailyVocabTarget: 1.5,
    },
    {
      schedules: [
        {
          label: "no id",
        },
      ],
    },
    {
      schedules: [
        {
          id: "",
        },
      ],
    },
  ]) {
    const res = await app.inject({
      method: "PATCH",
      url: "/api/settings/renshuu",
      payload,
    });
    assert.equal(res.statusCode, 400, JSON.stringify(payload));
  }
  await app.close();
});

test("PATCH /api/settings/profile rejects more than three goals", async () => {
  const app = await buildApp();
  const goal = (id: string) => ({
    id,
    title: `Goal ${id}`,
    notes: null,
    learningAreas: [],
    grammarPointIds: [],
    resources: [],
  });
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/profile",
    payload: {
      goals: [goal("g1"), goal("g2"), goal("g3"), goal("g4")],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/profile rejects a goal missing its title", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/profile",
    payload: {
      goals: [
        {
          id: "g1",
          learningAreas: ["Reading"],
          grammarPointIds: [],
          resources: [],
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/profile rejects an unknown learning area on a goal", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/profile",
    payload: {
      goals: [
        {
          id: "g1",
          title: "Read more",
          notes: null,
          learningAreas: ["Juggling"],
          grammarPointIds: [],
          resources: [],
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/profile accepts a full valid goal", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/profile",
    payload: {
      goals: [
        {
          id: "g1",
          title: "Shore up particles",
          notes: "は vs が especially",
          learningAreas: ["Grammar", "Writing"],
          grammarPointIds: ["p1"],
          resources: [
            {
              resourceId: "bk1",
              sectionIds: ["ch15"],
            },
          ],
        },
      ],
    },
  });
  // Without a live DB the handler fails downstream; schema validation must still pass.
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/xp rejects a negative rate", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/xp",
    payload: {
      rates: {
        shadowingLoop: -0.25,
      },
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/xp strips unknown rate keys", async () => {
  const app = await buildApp();
  // Fastify's AJV removes additional properties rather than rejecting them, so an unknown key is
  // silently dropped and the request proceeds as if it were absent.
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/xp",
    payload: {
      rates: {
        bribingTheTutor: 100,
      },
    },
  });
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/xp validates every rate key in XP_RATE_KEYS", async () => {
  const app = await buildApp();
  // A key the schema knows about is *validated* (negative → 400); a key it doesn't know about is
  // silently stripped by removeAdditional (→ not-400). So a 400 per key proves the route schema
  // covers the full canonical list — this is the regression guard for the schema drift that once
  // made readingPassiveMinute and dialogueLine un-saveable.
  for (const key of XP_RATE_KEYS) {
    const res = await app.inject({
      method: "PATCH",
      url: "/api/settings/xp",
      payload: {
        rates: {
          [key]: -1,
        },
      },
    });
    assert.equal(res.statusCode, 400, `rate key ${key} is missing from the route schema`);
  }
  await app.close();
});

test("PATCH /api/settings/xp accepts overrides and a full reset", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/xp",
    payload: {
      rates: {
        readingTranslatedSentence: 3,
        drillQuestion: null,
      },
    },
  });
  // Without a live DB the handler fails downstream; schema validation must still pass.
  assert.notEqual(res.statusCode, 400);
  const reset = await app.inject({
    method: "PATCH",
    url: "/api/settings/xp",
    payload: {
      rates: null,
    },
  });
  assert.notEqual(reset.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/xp accepts the theory-study rate keys", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/xp",
    payload: {
      rates: {
        theoryStudyPageDense: 3,
        theoryStudyPageMedium: 1.5,
        theoryStudyPageLight: 0.5,
        theoryStudyPer250Words: 1,
        theoryStudyNote: 0.25,
      },
    },
  });
  // Without a live DB the handler fails downstream; schema validation must still pass.
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/bookmarks accepts a theory tag mapping", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/bookmarks",
    payload: {
      theoryTags: {
        Theory: {
          id: "tag1",
          name: "Theory",
        },
      },
    },
  });
  // Schema validation must pass; persistence needs a live DB (not asserted here).
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/bookmarks rejects a theory tag missing its name", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/bookmarks",
    payload: {
      theoryTags: {
        Theory: {
          id: "tag1",
        },
      },
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/start rejects a lineup without a date", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      lineup: {
        items: [],
        exclusions: {
          mediaTypes: [],
          sessionTypes: [],
          learningAreas: [],
        },
      },
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/start rejects a malformed lineup date", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      lineup: {
        date: "July 20th",
        items: [],
        exclusions: {
          mediaTypes: [],
          sessionTypes: [],
          learningAreas: [],
        },
      },
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/start rejects an unknown suggestion kind or session type", async () => {
  const app = await buildApp();
  const badKind = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      lineup: {
        date: "2026-07-20",
        items: [
          {
            id: "i1",
            kind: "mystery",
            area: null,
            title: "??",
            description: null,
            to: "/start",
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
  });
  assert.equal(badKind.statusCode, 400);
  const badSessionType = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      lineup: {
        date: "2026-07-20",
        items: [],
        exclusions: {
          mediaTypes: [],
          sessionTypes: ["juggling"],
          learningAreas: [],
        },
      },
    },
  });
  assert.equal(badSessionType.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/start accepts favorites and a full valid lineup", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      favoriteResourceIds: ["bk-1", "bk-2"],
      lineup: {
        date: "2026-07-20",
        items: [
          {
            id: "i1",
            kind: "area",
            area: "Speaking",
            title: "Shadow section 3",
            description: "Speaking is your lowest area.",
            to: "/shadowing-sessions/new",
            search: {
              bookmarkId: "bk-1",
            },
            done: false,
          },
        ],
        exclusions: {
          mediaTypes: ["Book"],
          sessionTypes: ["drills"],
          learningAreas: ["Vocabulary"],
        },
      },
    },
  });
  // Without a live DB the handler fails downstream; schema validation must still pass.
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/start accepts a learner-authored custom item", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      lineup: {
        date: "2026-07-20",
        items: [
          {
            id: "custom-abc",
            kind: "custom",
            area: null,
            title: "Review yesterday's mistakes",
            description: null,
            to: "/reading-sessions/new",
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
  });
  // The "custom" kind must validate — a title-only custom item was previously rejected (400).
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/start accepts a deferred/carried-over item", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      deferred: [
        {
          id: "custom-abc",
          kind: "custom",
          area: null,
          title: "Finish yesterday's reading",
          description: null,
          to: "/reading-sessions/new",
          done: false,
          deferredTo: "2026-07-21",
        },
      ],
    },
  });
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/start accepts daily tasks and today's check-offs", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      dailyTasks: [
        {
          id: "task-1",
          resourceId: "res-genki",
          resourceTitle: "Genki I",
          label: null,
          area: "Reading",
        },
      ],
      dailyTaskDone: {
        date: "2026-07-24",
        doneIds: ["task-1"],
      },
    },
  });
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/start rejects a daily task missing its resourceId", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      dailyTasks: [
        {
          id: "task-1",
          resourceTitle: "Genki I",
          label: null,
          area: null,
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("parseScheduledTasks keeps well-formed dated tasks and drops the rest", () => {
  const tasks = parseScheduledTasks(
    JSON.stringify([
      {
        id: "sched-1",
        date: "2026-08-01",
        label: null,
        done: false,
        target: {
          kind: "question-sheet",
          questionSheetId: "qs-1",
          title: "Exercise 3",
          partId: "q2",
        },
      },
      {
        id: "sched-2",
        date: "2026-08-02",
        done: true,
        target: {
          kind: "resource",
          resourceId: "r-1",
          resourceTitle: "Genki",
          section: {
            id: "s1",
            label: "Ch. 3",
            type: "page",
          },
        },
      },
      // Legacy answer-sheet target → still kept.
      {
        id: "sched-legacy",
        date: "2026-08-04",
        target: {
          kind: "answer-sheet",
          answerSheetId: "as-1",
          title: "Old exercise",
          partId: "q2",
        },
      },
      // Bad date → dropped.
      {
        id: "sched-3",
        date: "nope",
        target: {
          kind: "resource",
          resourceId: "r",
        },
      },
      // Unknown target kind → dropped.
      {
        id: "sched-4",
        date: "2026-08-03",
        target: {
          kind: "spaceship",
        },
      },
    ]),
  );

  assert.deepEqual(
    tasks.map(t => t.id),
    ["sched-1", "sched-2", "sched-legacy"],
  );
  assert.equal(tasks[0].target.kind, "question-sheet");
  assert.equal(
    tasks[0].target.kind === "question-sheet" && tasks[0].target.questionSheetId,
    "qs-1",
  );
  assert.equal(tasks[1].done, true);
  assert.equal(tasks[1].target.kind === "resource" && tasks[1].target.section?.label, "Ch. 3");
  assert.equal(tasks[2].target.kind, "answer-sheet");
});

test("parseDailyTasks drops malformed entries; parseDailyTaskDone requires a valid date", () => {
  const tasks = parseDailyTasks(
    JSON.stringify([
      {
        id: "t1",
        resourceId: "r1",
        resourceTitle: "R",
        label: null,
        area: "Reading",
      },
      {
        id: "t2",
      }, // missing resourceId → dropped
      {
        id: "t3",
        resourceId: "r3",
        area: "Nope",
      }, // unknown area → nulled, kept
    ]),
  );
  assert.deepEqual(
    tasks.map(t => t.id),
    ["t1", "t3"],
  );
  assert.equal(tasks[0].area, "Reading");
  assert.equal(tasks[1].area, null);

  assert.equal(
    parseDailyTaskDone(
      JSON.stringify({
        date: "nope",
        doneIds: [],
      }),
    ),
    null,
  );
  assert.deepEqual(
    parseDailyTaskDone(
      JSON.stringify({
        date: "2026-07-24",
        doneIds: ["a", 2, "b"],
      }),
    ),
    {
      date: "2026-07-24",
      doneIds: ["a", "b"],
    },
  );
});

test("PATCH /api/settings/start rejects a deferred item without a deferredTo date", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      deferred: [
        {
          id: "i1",
          kind: "area",
          area: null,
          title: "No date",
          description: null,
          to: "/practice",
          done: false,
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("parseDeferredItems keeps valid entries and drops those with a bad/absent deferredTo", () => {
  const parsed = parseDeferredItems(
    JSON.stringify([
      {
        id: "ok",
        kind: "custom",
        area: null,
        title: "Carried",
        to: "/practice",
        done: false,
        deferredTo: "2026-07-21",
      },
      // Missing deferredTo → dropped.
      {
        id: "nodate",
        kind: "area",
        title: "No date",
        to: "/practice",
        done: false,
      },
      // Malformed deferredTo → dropped.
      {
        id: "baddate",
        kind: "area",
        title: "Bad date",
        to: "/practice",
        done: false,
        deferredTo: "tomorrow",
      },
    ]),
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, "ok");
  assert.equal(parsed[0].deferredTo, "2026-07-21");
});

test("parseDailyLineup drops malformed items and unknown exclusion values", () => {
  const parsed = parseDailyLineup(
    JSON.stringify({
      date: "2026-07-20",
      items: [
        {
          id: "ok",
          kind: "area",
          area: "Nonsense",
          title: "Fine",
          to: "/practice",
          done: "yes",
        },
        {
          id: "custom-ok",
          kind: "custom",
          area: null,
          title: "My own item",
          to: "/reading-sessions/new",
          done: true,
        },
        {
          kind: "area",
          title: "No id",
          to: "/practice",
        },
      ],
      exclusions: {
        mediaTypes: ["Book", 3],
        sessionTypes: ["drills", "juggling"],
        learningAreas: ["Reading", "Cooking"],
        complexityMin: 1,
        complexityMax: "nope",
      },
    }),
  );
  // The valid "area" and learner-authored "custom" items are kept; the id-less one is dropped.
  assert.equal(parsed?.items.length, 2);
  assert.equal(parsed?.items[0].id, "ok");
  assert.equal(parsed?.items[1].kind, "custom");
  assert.equal(parsed?.items[1].id, "custom-ok");
  // Unknown area coerces to null; a non-boolean done coerces to false.
  assert.equal(parsed?.items[0].area, null);
  assert.equal(parsed?.items[0].done, false);
  assert.deepEqual(parsed?.exclusions.mediaTypes, ["Book"]);
  assert.deepEqual(parsed?.exclusions.sessionTypes, ["drills"]);
  assert.deepEqual(parsed?.exclusions.learningAreas, ["Reading"]);
  // A numeric complexity bound is kept; a non-numeric one coerces to null.
  assert.equal(parsed?.exclusions.complexityMin, 1);
  assert.equal(parsed?.exclusions.complexityMax, null);
});

test("parseDailyLineup preserves the resource/section origin of a content item", () => {
  const parsed = parseDailyLineup(
    JSON.stringify({
      date: "2026-07-20",
      items: [
        {
          id: "section-a1",
          kind: "area",
          area: "Reading",
          title: 'Read "Ch. 1" of Book A',
          to: "/reading-sessions/new",
          resourceId: "bookA",
          sectionId: "a1",
          done: false,
        },
      ],
    }),
  );
  assert.equal(parsed?.items[0].resourceId, "bookA");
  assert.equal(parsed?.items[0].sectionId, "a1");
});

test("parseDailyLineup and parseFavoriteResourceIds tolerate corrupt values", () => {
  assert.equal(parseDailyLineup("not json"), null);
  assert.equal(
    parseDailyLineup(
      JSON.stringify({
        date: "yesterday",
        items: [],
      }),
    ),
    null,
  );
  assert.deepEqual(parseFavoriteResourceIds("not json"), []);
  assert.deepEqual(parseFavoriteResourceIds(JSON.stringify(["a", 2, "b"])), ["a", "b"]);
});

test("PATCH /api/settings/attention rejects an unknown attention kind", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/attention",
    payload: {
      hiddenKinds: ["sentence-correction", "not-a-kind"],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/attention rejects a hidden item missing its id", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/attention",
    payload: {
      hiddenItems: [
        {
          kind: "rewrite-ready",
          title: "Untitled",
          hiddenAt: "2026-08-09T12:00:00Z",
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/attention accepts hidden kinds and rows", async () => {
  const app = await buildApp();
  // No database needed: this asserts only that a valid payload passes schema validation.
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/attention",
    payload: {
      hiddenKinds: ["flashcard-pending"],
      hiddenItems: [
        {
          kind: "rewrite-ready",
          id: "wr1",
          title: "映画について",
          hiddenAt: "2026-08-09T12:00:00Z",
        },
      ],
    },
  });
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("parseHiddenAttentionKinds keeps known kinds and tolerates corrupt values", () => {
  assert.deepEqual(parseHiddenAttentionKinds(JSON.stringify(["rewrite-ready", "made-up", 7])), [
    "rewrite-ready",
  ]);
  assert.deepEqual(parseHiddenAttentionKinds("not json"), []);
  assert.deepEqual(parseHiddenAttentionKinds(null), []);
});

test("parseHiddenAttentionItems drops entries without a known kind and a string id", () => {
  const items = parseHiddenAttentionItems(
    JSON.stringify([
      {
        kind: "rewrite-ready",
        id: "wr1",
        title: "映画について",
        hiddenAt: "2026-08-09T12:00:00Z",
      },
      // Kept, with the missing title/timestamp defaulted rather than the row dropped.
      {
        kind: "sheet-due",
        id: "qs1",
      },
      {
        kind: "made-up",
        id: "x1",
      },
      {
        kind: "sheet-due",
        id: 12,
      },
      null,
    ]),
  );
  assert.deepEqual(
    items.map(i => i.id),
    ["wr1", "qs1"],
  );
  assert.equal(items[0].title, "映画について");
  assert.equal(items[1].title, null);
  assert.equal(items[1].hiddenAt, new Date(0).toISOString());
  assert.deepEqual(parseHiddenAttentionItems("not json"), []);
});

test("serializeSource stringifies a source and nulls an absent one", () => {
  const source = {
    kind: "tag" as const,
    id: "t1",
    label: "Vocab",
  };
  assert.equal(serializeSource(source), JSON.stringify(source));
  assert.equal(serializeSource(null), null);
});

test("serializeTagMap stringifies a non-empty map and nulls an empty/absent one", () => {
  const map = {
    Reading: {
      id: "tag1",
      name: "Reading",
    },
  };
  assert.equal(serializeTagMap(map), JSON.stringify(map));
  assert.equal(serializeTagMap({}), null);
  assert.equal(serializeTagMap(null), null);
});

test(
  "PATCH then GET /api/settings/ocr persists keys and returns only a masked view",
  {
    skip: !process.env.RUN_DB_TESTS,
  },
  async () => {
    const app = await buildApp();
    try {
      const stored = await app.inject({
        method: "PATCH",
        url: "/api/settings/ocr",
        payload: {
          ocrSpaceApiKey: "abcdef1234",
          googleVisionApiKey: "AIzaWXYZ",
        },
      });
      assert.equal(stored.statusCode, 200);
      const storedView = stored.json() as OcrSettings;
      assert.equal(storedView.ocrSpace.configured, true);
      assert.equal(storedView.ocrSpace.hint, "1234");
      assert.equal(storedView.googleVision.configured, true);
      assert.equal(storedView.googleVision.hint, "WXYZ");
      // The raw secret must never be echoed back to the client.
      assert.ok(!JSON.stringify(storedView).includes("abcdef1234"));

      const view = await app.inject({
        method: "GET",
        url: "/api/settings/ocr",
      });
      assert.equal(view.statusCode, 200);
      assert.equal((view.json() as OcrSettings).ocrSpace.hint, "1234");

      // Empty string clears a key; omitting the other leaves it unchanged.
      const cleared = await app.inject({
        method: "PATCH",
        url: "/api/settings/ocr",
        payload: {
          ocrSpaceApiKey: "",
        },
      });
      assert.equal(cleared.statusCode, 200);
      const clearedView = cleared.json() as OcrSettings;
      assert.equal(clearedView.ocrSpace.configured, false);
      assert.equal(clearedView.ocrSpace.hint, null);
      assert.equal(clearedView.googleVision.configured, true);
    } finally {
      // Leave the settings table clean for re-runs.
      await app.inject({
        method: "PATCH",
        url: "/api/settings/ocr",
        payload: {
          ocrSpaceApiKey: "",
          googleVisionApiKey: "",
        },
      });
      await app.close();
    }
  },
);

// `scheduledTasks` was missing from the body schema, so removeAdditional stripped it and scheduled
// tasks never saved. A malformed task can only be rejected if the field is validated at all.
test("PATCH /api/settings/start validates scheduledTasks instead of dropping them", async () => {
  const app = await buildApp();
  const badDate = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      scheduledTasks: [
        {
          id: "sched-1",
          date: "tomorrow",
          label: null,
          target: {
            kind: "resource",
            resourceId: "r1",
            resourceTitle: "Book",
            section: null,
          },
          done: false,
        },
      ],
    },
  });
  assert.equal(badDate.statusCode, 400);
  const badKind = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      scheduledTasks: [
        {
          id: "sched-1",
          date: "2026-07-21",
          target: {
            kind: "video",
          },
          done: false,
        },
      ],
    },
  });
  assert.equal(badKind.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/start accepts resource and question-sheet scheduled tasks", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/start",
    payload: {
      scheduledTasks: [
        {
          id: "sched-1",
          date: "2026-07-21",
          label: "Chapter 3",
          target: {
            kind: "resource",
            resourceId: "r1",
            resourceTitle: "Book",
            section: {
              id: "s1",
              label: "Ch. 3",
              type: "page",
              startValue: "40",
              endValue: "52",
            },
          },
          done: false,
        },
        {
          id: "sched-2",
          date: "2026-07-21",
          label: null,
          target: {
            kind: "question-sheet",
            questionSheetId: "qs1",
            title: "Genki L5",
            partId: null,
          },
          done: true,
        },
      ],
    },
  });
  assert.notEqual(res.statusCode, 400);
  await app.close();
});
