import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isBlockedWord,
  isSameWord,
  readRenshuuWordSearch,
  vocabQueueTab,
} from "@sentence-bank/types";

import { buildApp } from "@/app";

// Route tests use Fastify's `inject` and JSON-schema validation, so they run without a live
// database; the queue rules are pure functions and are tested directly.

const ID = "11111111-1111-4111-8111-111111111111";

async function post(url: string, payload: unknown) {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url,
    payload: payload as object,
  });
  await app.close();
  return res;
}

test("POST /api/vocab/offer rejects an empty word list and a word without a term", async () => {
  assert.equal(
    (
      await post("/api/vocab/offer", {
        words: [],
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await post("/api/vocab/offer", {
        words: [
          {
            reading: "ねこ",
          },
        ],
      })
    ).statusCode,
    400,
  );
});

test("POST /api/vocab/offer accepts a valid payload", async () => {
  const res = await post("/api/vocab/offer", {
    words: [
      {
        term: "猫",
        reading: "ねこ",
        meaning: "cat",
      },
    ],
  });
  assert.notEqual(res.statusCode, 400);
});

test("the bulk queue routes reject missing, empty and non-uuid ids", async () => {
  for (const url of ["/api/vocab/mark-added", "/api/vocab/renshuu-check"]) {
    assert.equal((await post(url, {})).statusCode, 400);
    assert.equal(
      (
        await post(url, {
          ids: [],
        })
      ).statusCode,
      400,
    );
    assert.equal(
      (
        await post(url, {
          ids: ["nope"],
        })
      ).statusCode,
      400,
    );
  }
});

test("eject and restore reject a non-uuid id", async () => {
  assert.equal((await post("/api/vocab/not-a-uuid/eject", {})).statusCode, 400);
  assert.equal((await post("/api/vocab/not-a-uuid/restore", undefined)).statusCode, 400);
});

test("POST /api/vocab/:id/eject accepts an optional reason", async () => {
  assert.notEqual(
    (
      await post(`/api/vocab/${ID}/eject`, {
        reason: "too obscure",
      })
    ).statusCode,
    400,
  );
});

test("POST /api/vocab/:id/renshuu-status only takes a known status", async () => {
  assert.equal(
    (
      await post(`/api/vocab/${ID}/renshuu-status`, {
        status: "missing",
      })
    ).statusCode,
    400,
  );
  assert.notEqual(
    (
      await post(`/api/vocab/${ID}/renshuu-status`, {
        status: "not_found",
      })
    ).statusCode,
    400,
  );
});

test("POST /api/vocab-blocklist requires a term", async () => {
  assert.equal(
    (
      await post("/api/vocab-blocklist", {
        reading: "ねこ",
      })
    ).statusCode,
    400,
  );
});

test("isBlockedWord matches the term, and the reading only when both sides have one", () => {
  const blocklist = [
    {
      term: "上手",
      reading: "じょうず",
    },
    {
      term: "御座る",
      reading: "",
    },
  ];
  assert.equal(
    isBlockedWord(blocklist, {
      term: "上手",
      reading: "じょうず",
    }),
    true,
  );
  assert.equal(
    isBlockedWord(blocklist, {
      term: "上手",
      reading: "うわて",
    }),
    false,
  );
  assert.equal(
    isBlockedWord(blocklist, {
      term: " 上手 ",
    }),
    true,
  );
  assert.equal(
    isBlockedWord(blocklist, {
      term: "御座る",
      reading: "ござる",
    }),
    true,
  );
  assert.equal(
    isBlockedWord(blocklist, {
      term: "下手",
    }),
    false,
  );
});

test("isSameWord treats a missing reading as a wildcard", () => {
  assert.equal(
    isSameWord(
      {
        term: "猫",
        reading: "ねこ",
      },
      {
        term: "猫",
      },
    ),
    true,
  );
  assert.equal(
    isSameWord(
      {
        term: "上手",
        reading: "じょうず",
      },
      {
        term: "上手",
        reading: "うわて",
      },
    ),
    false,
  );
});

test("vocabQueueTab files queued words by what Renshuu said", () => {
  assert.equal(
    vocabQueueTab({
      queueState: "queued",
      renshuuStatus: "unchecked",
    }),
    "to-add",
  );
  assert.equal(
    vocabQueueTab({
      queueState: "queued",
      renshuuStatus: "available",
    }),
    "to-add",
  );
  assert.equal(
    vocabQueueTab({
      queueState: "queued",
      renshuuStatus: "not_found",
    }),
    "not-in-renshuu",
  );
  assert.equal(
    vocabQueueTab({
      queueState: "added",
      renshuuStatus: "studying",
    }),
    null,
  );
  assert.equal(
    vocabQueueTab({
      queueState: "ejected",
      renshuuStatus: "not_found",
    }),
    null,
  );
});

test("readRenshuuWordSearch tells studying, available and not found apart", () => {
  const body = {
    words: [
      {
        id: 4021,
        kanji_full: "猫",
        hiragana_full: "ねこ",
        presence: {
          lists: [
            {
              list_id: 1,
            },
          ],
          scheds: [],
        },
      },
      {
        id: 77,
        kanji_full: "犬",
        hiragana_full: "いぬ",
        presence: {
          lists: [],
          scheds: [],
        },
      },
    ],
  };
  assert.deepEqual(
    readRenshuuWordSearch(body, {
      term: "猫",
      reading: "ねこ",
    }),
    {
      status: "studying",
      wordId: "4021",
    },
  );
  assert.deepEqual(
    readRenshuuWordSearch(body, {
      term: "犬",
    }),
    {
      status: "available",
      wordId: "77",
    },
  );
  assert.deepEqual(
    readRenshuuWordSearch(body, {
      term: "鼬",
    }),
    {
      status: "not_found",
      wordId: null,
    },
  );
  // A kana-only word matches on the reading field.
  assert.equal(
    readRenshuuWordSearch(body, {
      term: "いぬ",
    })?.status,
    "available",
  );
});

test("readRenshuuWordSearch returns null for a body it can't read, never a false 'not found'", () => {
  assert.equal(
    readRenshuuWordSearch(null, {
      term: "猫",
    }),
    null,
  );
  assert.equal(
    readRenshuuWordSearch(
      {
        error: "nope",
      },
      {
        term: "猫",
      },
    ),
    null,
  );
  assert.equal(
    readRenshuuWordSearch("<html>", {
      term: "猫",
    }),
    null,
  );
});
