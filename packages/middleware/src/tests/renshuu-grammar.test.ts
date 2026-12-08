import assert from "node:assert/strict";
import { test } from "node:test";

import {
  parseRenshuuGrammarId,
  readRenshuuGrammarSearch,
  renshuuGrammarUrl,
} from "@sentence-bank/types";

import { buildApp } from "@/app";

const POINT = "11111111-1111-4111-8111-111111111111";

test("parseRenshuuGrammarId reads a bare id and both renshuu.org link forms", () => {
  assert.equal(parseRenshuuGrammarId(" 184 "), "184");
  assert.equal(
    parseRenshuuGrammarId("https://www.renshuu.org/grammar/184/%E3%81%95%E3%81%88~%E3%81%B0"),
    "184",
  );
  assert.equal(parseRenshuuGrammarId("https://renshuu.org/grammar/473/"), "473");
  assert.equal(parseRenshuuGrammarId("https://www.renshuu.org/grammar/63"), "63");
  assert.equal(
    parseRenshuuGrammarId("https://renshuu.org/index.php?id=150&page=grammar%2Findividual"),
    "150",
  );
});

test("parseRenshuuGrammarId rejects anything else", () => {
  for (const value of [
    "",
    "abc",
    "184a",
    "https://example.com/grammar/184/",
    "https://www.renshuu.org/vocab/184/",
    "https://renshuu.org/index.php?id=150&page=vocab%2Findividual",
    "https://evilrenshuu.org/grammar/184/",
  ]) {
    assert.equal(parseRenshuuGrammarId(value), null, value);
  }
});

test("renshuuGrammarUrl builds the entry's page link", () => {
  assert.equal(renshuuGrammarUrl("184"), "https://www.renshuu.org/grammar/184/");
});

test("readRenshuuGrammarSearch reads entries, tolerating shapes and skipping id-less ones", () => {
  const entries = readRenshuuGrammarSearch({
    grammar: [
      {
        id: 927,
        title_japanese: "ましょう",
        title_english: "let's",
        meaning: {
          en: "Let's do",
        },
      },
      {
        id: "6",
        title_english: "without",
      },
      {
        title_english: "no id",
      },
    ],
  });
  assert.deepEqual(entries, [
    {
      id: "927",
      titleJapanese: "ましょう",
      titleEnglish: "let's",
      meaning: "Let's do",
      url: "https://www.renshuu.org/grammar/927/",
    },
    {
      id: "6",
      titleJapanese: null,
      titleEnglish: "without",
      meaning: null,
      url: "https://www.renshuu.org/grammar/6/",
    },
  ]);
  assert.deepEqual(
    readRenshuuGrammarSearch({
      results: [
        {
          id: 1,
        },
      ],
    })?.map(e => e.id),
    ["1"],
  );
  assert.deepEqual(
    readRenshuuGrammarSearch({
      grammar: [],
    }),
    [],
  );
});

test("readRenshuuGrammarSearch returns null for an unreadable body", () => {
  assert.equal(readRenshuuGrammarSearch("nope"), null);
  assert.equal(
    readRenshuuGrammarSearch({
      error: "bad",
    }),
    null,
  );
});

test("GET /api/renshuu/grammar/search requires a query", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: "/api/renshuu/grammar/search",
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/grammar-points/:id rejects a renshuuGrammarId that isn't an id or a Renshuu link", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: `/api/grammar-points/${POINT}`,
    payload: {
      renshuuGrammarId: "https://example.com/grammar/184/",
    },
  });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().message, /not a Renshuu grammar id/);
  await app.close();
});

test("POST /api/grammar-points rejects an unreadable renshuuGrammarId", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/grammar-points",
    payload: {
      title: "〜ましょう",
      renshuuGrammarId: "lets",
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});
