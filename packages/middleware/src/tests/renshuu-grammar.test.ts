import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseJlptLevel,
  parseRenshuuGrammarId,
  readRenshuuGrammarEntry,
  readRenshuuGrammarSearch,
  readRenshuuJlpt,
  renshuuGrammarUrl,
} from "@sentence-bank/types";
import { buildApp } from "@/app";
import { renshuuJlptLookupFor } from "@/services/grammar-points";

const POINT = "11111111-1111-4111-8111-111111111111";

test("parseRenshuuGrammarId reads a bare id and both renshuu.org link forms", () => {
  assert.equal(parseRenshuuGrammarId(" 184 "), "184");
  assert.equal(parseRenshuuGrammarId("https://www.renshuu.org/grammar/184/%E3%81%95%E3%81%88~%E3%81%B0"), "184");
  assert.equal(parseRenshuuGrammarId("https://renshuu.org/grammar/473/"), "473");
  assert.equal(parseRenshuuGrammarId("https://www.renshuu.org/grammar/63"), "63");
  assert.equal(parseRenshuuGrammarId("https://renshuu.org/index.php?id=150&page=grammar%2Findividual"), "150");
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
        jlpt: "N5",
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
      jlpt: "N5",
      url: "https://www.renshuu.org/grammar/927/",
    },
    {
      id: "6",
      titleJapanese: null,
      titleEnglish: "without",
      meaning: null,
      jlpt: null,
      url: "https://www.renshuu.org/grammar/6/",
    },
  ]);
  assert.deepEqual(readRenshuuGrammarSearch({
    results: [{
      id: 1,
    }],
  })?.map(e => e.id), ["1"]);
  assert.deepEqual(readRenshuuGrammarSearch({
    grammar: [],
  }), []);
});

test("readRenshuuGrammarSearch returns null for an unreadable body", () => {
  assert.equal(readRenshuuGrammarSearch("nope"), null);
  assert.equal(readRenshuuGrammarSearch({
    error: "bad",
  }), null);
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

test("parseJlptLevel reads the usual spellings of one level", () => {
  for (const [raw, level] of [["N5", "N5"], ["n4", "N4"], ["JLPT N3", "N3"], ["jlpt-n2", "N2"], [1, "N1"], ["5", "N5"]] as const) {
    assert.equal(parseJlptLevel(raw), level, String(raw));
  }
  for (const raw of ["", "N6", 0, 6, "N5,N4", null, undefined, {}]) {
    assert.equal(parseJlptLevel(raw), null, String(raw));
  }
});

test("readRenshuuJlpt tries the likely fields, then a tag list with exactly one level", () => {
  assert.equal(readRenshuuJlpt({
    jlpt_level: "n4",
  }), "N4");
  assert.equal(readRenshuuJlpt({
    level: 3,
  }), "N3");
  assert.equal(readRenshuuJlpt({
    tags: ["casual", {
      name: "JLPT N2",
    }],
  }), "N2");
  assert.equal(readRenshuuJlpt({
    tags: ["N5", "N4"],
  }), null, "two levels is no level");
  assert.equal(readRenshuuJlpt({
    title_english: "let's",
  }), null);
});

test("readRenshuuGrammarEntry reads the entry bare or under grammar", () => {
  assert.equal(readRenshuuGrammarEntry({
    id: 184,
    jlpt: "N3",
  })?.jlpt, "N3");
  assert.equal(readRenshuuGrammarEntry({
    grammar: {
      id: "184",
      jlpt: "N2",
    },
  })?.jlpt, "N2");
  assert.equal(readRenshuuGrammarEntry({
    grammar: [{
      id: 184,
    }],
  })?.id, "184");
  assert.equal(readRenshuuGrammarEntry({
    error: "not found",
  }), null);
});

test("a Renshuu entry's JLPT level is looked up once, then kept in TripTap", () => {
  assert.equal(renshuuJlptLookupFor({
    renshuuGrammarId: "184",
  }, null), "184", "a new link is looked up");
  assert.equal(renshuuJlptLookupFor({
    renshuuGrammarId: "184",
  }, {
    jlptRenshuuId: "184",
  }), null, "already checked: no call");
  assert.equal(renshuuJlptLookupFor({
    renshuuGrammarId: "473",
  }, {
    jlptRenshuuId: "184",
  }), "473", "a different entry is looked up");
  assert.equal(renshuuJlptLookupFor({
    renshuuGrammarId: "184",
    jlpt: "N4",
  }, null), null, "a level set by hand needs no lookup");
  assert.equal(renshuuJlptLookupFor({
    title: "x",
  } as { renshuuGrammarId?: string }, null), null, "no link in the write");
});
