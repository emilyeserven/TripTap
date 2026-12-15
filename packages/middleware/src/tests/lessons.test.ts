import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeHomework } from "@sentence-bank/types";

import { buildApp } from "@/app";

// Route tests use Fastify's `inject` and JSON-schema validation, so they run without a live
// database; the homework normalizer is a pure function and is tested directly.

const LESSON_ID = "11111111-1111-4111-8111-111111111111";

test("normalizeHomework trims, drops blank titles and empty resource rows, and dedupes sections", () => {
  assert.deepEqual(
    normalizeHomework([
      {
        id: "a",
        title: "  Exercises 3 and 4 ",
        notes: "  ",
        resources: [
          {
            resourceId: "book-1",
            sectionIds: ["s1", "s2", "s1"],
          },
          {
            resourceId: "",
            sectionIds: [],
          },
        ],
      },
      {
        id: "b",
        title: "   ",
      },
      {
        id: "c",
        title: "Write five sentences",
        notes: "Due Friday",
        done: true,
      },
    ]),
    [
      {
        id: "a",
        title: "Exercises 3 and 4",
        notes: null,
        resources: [
          {
            resourceId: "book-1",
            sectionIds: ["s1", "s2"],
          },
        ],
        done: false,
      },
      {
        id: "c",
        title: "Write five sentences",
        notes: "Due Friday",
        resources: [],
        done: true,
      },
    ],
  );
});

test("normalizeHomework stores an empty list as null", () => {
  assert.equal(normalizeHomework([]), null);
  assert.equal(normalizeHomework(null), null);
  assert.equal(
    normalizeHomework([
      {
        id: "a",
        title: "",
      },
    ]),
    null,
  );
});

test("PATCH /api/lessons/:id accepts homework items assigned to resources and sections", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: `/api/lessons/${LESSON_ID}`,
    payload: {
      homework: [
        {
          id: "hw-1",
          title: "Workbook p. 42",
          resources: [
            {
              resourceId: "book-1",
              sectionIds: ["ch-3"],
            },
          ],
        },
      ],
    },
  });
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/lessons/:id rejects a homework item without a title", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: `/api/lessons/${LESSON_ID}`,
    payload: {
      homework: [
        {
          id: "hw-1",
          resources: [],
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});
