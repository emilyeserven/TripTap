import type { CondensePlanPoint } from "@sentence-bank/types";

import assert from "node:assert/strict";
import { test } from "node:test";

import { findDuplicateGrammarPoint, planCondense } from "@sentence-bank/types";

import { buildApp } from "@/app";

// Route tests use Fastify's `inject` and JSON-schema validation, so they run without a live
// database; the condensing rules are a pure function and are tested directly.

const SETTLED = "11111111-1111-4111-8111-111111111111";
const NEW_A = "22222222-2222-4222-8222-222222222222";
const NEW_B = "33333333-3333-4333-8333-333333333333";

function point(id: string, over: Partial<CondensePlanPoint> = {}): CondensePlanPoint {
  return {
    id,
    status: "new",
    examples: [],
    easyExamples: [],
    tagId: null,
    tagName: null,
    renshuuGrammarId: null,
    ...over,
  };
}

test("GET /api/grammar-points rejects an unknown status", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: "/api/grammar-points?status=curated",
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/grammar-points/:id rejects a non-uuid id", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/grammar-points/not-a-uuid",
    payload: {
      renshuuGrammarId: "123",
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/grammar-points/:id cannot set status to merged directly", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: `/api/grammar-points/${SETTLED}`,
    payload: {
      status: "merged",
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/grammar-points/:id accepts a Renshuu grammar id", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: `/api/grammar-points/${SETTLED}`,
    payload: {
      renshuuGrammarId: "4821",
    },
  });
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("POST /api/grammar-points/condense/apply rejects an empty batch", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/grammar-points/condense/apply",
    payload: {
      decisions: [],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/grammar-points/condense/apply rejects an unknown action", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/grammar-points/condense/apply",
    payload: {
      decisions: [
        {
          id: NEW_A,
          action: "delete",
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("planCondense merges a new point into a settled one, adding only what it lacks", () => {
  const plan = planCondense(
    [
      point(SETTLED, {
        status: "settled",
        examples: [
          {
            jp: "行きたいんですが。",
            en: "I'd like to go, but…",
          },
        ],
        tagId: "tag-settled",
        tagName: "〜たいんですが",
      }),
      point(NEW_A, {
        examples: [
          {
            jp: "行きたいんですが。",
            en: "duplicate, must not be added twice",
          },
          {
            jp: "予約したいんですが。",
            en: "I'd like to make a reservation.",
          },
        ],
        tagId: "tag-new",
        tagName: "other",
        renshuuGrammarId: "4821",
      }),
    ],
    [
      {
        id: NEW_A,
        action: "merge",
        intoId: SETTLED,
      },
    ],
  );

  assert.equal(plan.merged, 1);
  assert.deepEqual(plan.skipped, []);
  assert.deepEqual(plan.patches.find(p => p.id === NEW_A)?.set, {
    status: "merged",
    mergedIntoId: SETTLED,
  });
  const target = plan.patches.find(p => p.id === SETTLED)?.set;
  assert.deepEqual(
    target?.examples?.map(e => e.jp),
    ["行きたいんですが。", "予約したいんですが。"],
  );
  // The target already has a tag, so the source's is not taken; it has no Renshuu id, so that is.
  assert.equal(target?.tagId, undefined);
  assert.equal(target?.renshuuGrammarId, "4821");
});

test("planCondense never lets a settled point be merged away or dropped", () => {
  const plan = planCondense(
    [
      point(SETTLED, {
        status: "settled",
      }),
      point(NEW_A),
    ],
    [
      {
        id: SETTLED,
        action: "drop",
      },
      {
        id: SETTLED,
        action: "merge",
        intoId: NEW_A,
      },
    ],
  );
  assert.equal(plan.patches.length, 0);
  assert.equal(plan.skipped.length, 2);
});

test("planCondense only merges into a settled point or one the same batch keeps", () => {
  const points = [point(NEW_A), point(NEW_B)];
  const refused = planCondense(points, [
    {
      id: NEW_A,
      action: "merge",
      intoId: NEW_B,
    },
  ]);
  assert.equal(refused.merged, 0);
  assert.equal(refused.skipped.length, 1);

  const allowed = planCondense(points, [
    {
      id: NEW_A,
      action: "merge",
      intoId: NEW_B,
    },
    {
      id: NEW_B,
      action: "keep",
      title: "〜たい",
    },
  ]);
  assert.equal(allowed.merged, 1);
  assert.equal(allowed.kept, 1);
  assert.deepEqual(allowed.patches.find(p => p.id === NEW_B && p.set.status)?.set, {
    status: "settled",
    title: "〜たい",
  });
});

test("planCondense skips bad decisions without failing the batch", () => {
  const plan = planCondense(
    [point(NEW_A), point(NEW_B)],
    [
      {
        id: "44444444-4444-4444-8444-444444444444",
        action: "keep",
      },
      {
        id: NEW_A,
        action: "merge",
      },
      {
        id: NEW_A,
        action: "merge",
        intoId: NEW_A,
      },
      {
        id: NEW_B,
        action: "drop",
      },
      {
        id: NEW_B,
        action: "keep",
      },
    ],
  );
  assert.equal(plan.dropped, 1);
  assert.equal(plan.kept, 0);
  assert.equal(plan.skipped.length, 4);
});

test("POST /api/grammar-points requires a title", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/grammar-points",
    payload: {
      nuance: "regret / completion",
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/grammar-points rejects status merged or dropped", async () => {
  const app = await buildApp();
  for (const status of ["merged", "dropped"]) {
    const res = await app.inject({
      method: "POST",
      url: "/api/grammar-points",
      payload: {
        title: "〜てしまう",
        status,
      },
    });
    assert.equal(res.statusCode, 400, status);
  }
  await app.close();
});

test("POST /api/grammar-points rejects an unknown ruleSlug before touching the database", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/grammar-points",
    payload: {
      title: "〜てしまう",
      ruleSlug: "no-such-rule",
    },
  });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().message, /Unknown ruleSlug/);
  await app.close();
});

test("POST /api/grammar-points accepts a full point", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/grammar-points",
    payload: {
      title: "〜てしまう",
      nuance: "regret / completion",
      summary: "Something happened completely, often with regret.",
      examples: [
        {
          jp: "財布を忘れてしまった。",
          en: "I (unfortunately) forgot my wallet.",
        },
      ],
      status: "new",
    },
  });
  assert.notEqual(res.statusCode, 400);
  await app.close();
});

test("findDuplicateGrammarPoint matches title and nuance, ignoring 〜, case and spaces", () => {
  const points = [
    {
      id: "a",
      title: "は",
      nuance: "topic marker",
      status: "settled" as const,
    },
    {
      id: "b",
      title: "〜てしまう",
      nuance: null,
      status: "new" as const,
    },
    {
      id: "c",
      title: "ても",
      nuance: null,
      status: "dropped" as const,
    },
  ];
  assert.equal(
    findDuplicateGrammarPoint(points, {
      title: "は",
      nuance: " Topic Marker ",
    })?.id,
    "a",
  );
  assert.equal(
    findDuplicateGrammarPoint(points, {
      title: "は",
      nuance: "contrast",
    }),
    undefined,
  );
  assert.equal(
    findDuplicateGrammarPoint(points, {
      title: "てしまう",
    })?.id,
    "b",
  );
  assert.equal(
    findDuplicateGrammarPoint(points, {
      title: "〜てしまう",
      nuance: "regret",
    }),
    undefined,
  );
  // A retired point doesn't block re-adding it.
  assert.equal(
    findDuplicateGrammarPoint(points, {
      title: "〜ても",
    }),
    undefined,
  );
});
