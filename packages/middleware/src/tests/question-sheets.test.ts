import assert from "node:assert/strict";
import { test } from "node:test";

import { buildApp } from "@/app";

// These tests use Fastify's `inject` and JSON-schema validation, so they run without a live database.

test("POST /api/question-sheets rejects a payload missing title", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      layout: "list",
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets rejects an unknown layout", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Chapter 3 drills",
      layout: "matrix",
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets rejects a question missing a prompt", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Chapter 3 drills",
      layout: "list",
      questions: [
        {
          id: "q1",
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets rejects a non-string bookmarkId", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Chapter 3 drills",
      layout: "list",
      bookmarkId: {
        id: "b1",
      },
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets accepts grammar tags", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "て-form drills",
      layout: "list",
      grammarTerms: [
        {
          id: "t1",
          name: "て-form",
          kind: "tag",
          sourceId: "g-src",
          sourceLabel: "Grammar",
          category: "grammar",
        },
      ],
    },
  });
  // 200/201 when the DB is available, or a 5xx if it isn't — but never a 400 (the payload is valid).
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets rejects a grammar tag with an unknown kind", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "て-form drills",
      layout: "list",
      grammarTerms: [
        {
          id: "t1",
          name: "て-form",
          kind: "folder",
          sourceId: "g-src",
          sourceLabel: "Grammar",
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets accepts a valid list sheet with parts, a bookmark, and a due date", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Genki L3 workbook",
      layout: "list",
      notes: "Section II",
      bookmarkId: "b1",
      bookmarkTitle: "Genki I — Lesson 3",
      bookmarkUrl: "https://example.com/genki-l3",
      dueDate: "2026-08-01T00:00:00.000Z",
      questions: [
        {
          id: "q1",
          prompt: "Translate the following.",
          parts: [
            {
              id: "p1",
              label: "(a)",
            },
            {
              id: "p2",
              label: "(b)",
            },
          ],
        },
        {
          id: "q2",
          prompt: "Write a short paragraph about your weekend.",
        },
      ],
    },
  });
  // Valid payload — 201 with a DB, or a 5xx without one, but never a 400.
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets accepts a list sheet with nested sub-parts", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Nested drills",
      layout: "list",
      questions: [
        {
          id: "q1",
          prompt: "Answer each part.",
          parts: [
            {
              id: "p1",
              label: "(a)",
              parts: [
                {
                  id: "p1i",
                  label: "(i)",
                },
                {
                  id: "p1ii",
                  label: "(ii)",
                  parts: [
                    {
                      id: "p1ii1",
                      label: "•",
                    },
                  ],
                },
              ],
            },
            {
              id: "p2",
              label: "(b)",
            },
          ],
        },
      ],
    },
  });
  // Valid recursive payload — 201 with a DB, or a 5xx without one, but never a 400.
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets rejects a nested sub-part missing its label", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Nested drills",
      layout: "list",
      questions: [
        {
          id: "q1",
          prompt: "Answer each part.",
          parts: [
            {
              id: "p1",
              label: "(a)",
              parts: [
                {
                  id: "p1i", // missing required `label` — the recursive schema must validate at every depth
                },
              ],
            },
          ],
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets accepts question text on parts and heading parts", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Particles",
      layout: "list",
      questions: [
        {
          id: "q1",
          prompt: "Fill in the blank with the correct particle.",
          parts: [
            {
              id: "p1",
              label: "(a)",
              text: "東京＿＿行きます。",
            },
            {
              id: "p2",
              label: "(b)",
              text: "Choose one:",
              parts: [
                {
                  id: "p2i",
                  label: "(i)",
                  text: "私＿＿学生です。",
                },
              ],
            },
          ],
        },
      ],
    },
  });
  // Valid payload — 201 with a DB, or a 5xx without one, but never a 400.
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets rejects non-string part text", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Particles",
      layout: "list",
      questions: [
        {
          id: "q1",
          prompt: "Fill in the blank.",
          parts: [
            {
              id: "p1",
              label: "(a)",
              text: {
                ja: "東京＿＿行きます。",
              },
            },
          ],
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/question-sheets/:id accepts the daily-question flag", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/question-sheets/00000000-0000-0000-0000-000000000000",
    payload: {
      dailyQuestionEnabled: true,
    },
  });
  // Valid payload — 200/404 with a DB, or a 5xx without one, but never a 400.
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets rejects a non-boolean daily-question flag", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Particles",
      layout: "list",
      dailyQuestionEnabled: {
        on: true,
      },
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets accepts valid learning areas", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Chapter 3 drills",
      layout: "list",
      learningAreas: ["Grammar", "Vocabulary"],
    },
  });
  // Valid payload — 201 with a DB, or a 5xx without one, but never a 400.
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets rejects an unknown learning area", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Chapter 3 drills",
      layout: "list",
      learningAreas: ["Grammar", "Kanji"], // "Kanji" is not a valid learning area
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets rejects a non-array learningAreas", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Chapter 3 drills",
      layout: "list",
      learningAreas: {
        grammar: true,
      }, // an object can't be coerced to an array
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/question-sheets accepts a valid grid sheet", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/question-sheets",
    payload: {
      title: "Verb conjugation table",
      layout: "grid",
      grid: {
        columns: ["dictionary", "ます", "て", "ない"],
        rows: [
          {
            id: "r1",
            label: "食べる",
          },
          {
            id: "r2",
            label: "飲む",
          },
        ],
      },
    },
  });
  assert.notEqual(res.statusCode, 400);
  await app.close();
});
