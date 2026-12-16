import assert from "node:assert/strict";
import { describe, it, test } from "node:test";

import { parseLessonImport, planLessonImport } from "@sentence-bank/types";

import { buildApp } from "@/app";

const emptyContext = {
  title: null,
  wordNotes: [],
  homeworkTitles: [],
  sentenceTexts: [],
  grammarPoints: [],
};

describe("parseLessonImport", () => {
  it("reads JSON wrapped in a code fence and prose", () => {
    const parsed = parseLessonImport(
      'Here you go:\n```json\n{"words":[{"word":"予約","reading":"よやく"}]}\n```\nDone.',
    );
    assert.equal(parsed.ok, true);
    if (parsed.ok) assert.equal(parsed.data.words?.[0]?.word, "予約");
  });

  it("ignores input fields the model echoed back at the top level", () => {
    const parsed = parseLessonImport(
      JSON.stringify({
        title: "Grammar: 〜たり and なかなか",
        date: "2026-12-15",
        tutor: "Mizuki-sensei",
        words: [],
        homework: [{ title: "Workbook lesson 13, part 8" }],
      }),
    );
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.data.homework?.[0]?.title, "Workbook lesson 13, part 8");
      assert.equal("date" in parsed.data, false);
    }
  });

  it("rejects stray keys and names the path", () => {
    const parsed = parseLessonImport(
      JSON.stringify({
        words: [
          {
            word: "予約",
            furigana: "よやく",
          },
        ],
      }),
    );
    assert.equal(parsed.ok, false);
    if (!parsed.ok) assert.match(parsed.errors[0] ?? "", /words\.0/);
  });

  it("accepts an answer holding only homework", () => {
    const parsed = parseLessonImport(JSON.stringify({ homework: [{ title: "Read ch. 3" }] }));
    assert.equal(parsed.ok, true);
  });

  it("rejects an answer with no object or nothing in it", () => {
    assert.equal(parseLessonImport("sorry, I can't").ok, false);
    assert.equal(parseLessonImport('{"words":[]}').ok, false);
  });
});

describe("planLessonImport", () => {
  it("flags words already on the lesson and repeats within the answer", () => {
    const plan = planLessonImport(
      {
        words: [
          {
            word: "予約",
            reading: "よやく",
          },
          {
            word: "席",
          },
          {
            word: "席",
            reading: "せき",
          },
        ],
      },
      {
        ...emptyContext,
        wordNotes: [
          {
            word: "予約",
            reading: null,
          },
        ],
      },
    );
    assert.deepEqual(
      plan.words.map(w => w.duplicate !== null),
      [true, false, true],
    );
  });

  it("flags sentences the lesson has, ignoring whitespace", () => {
    const plan = planLessonImport(
      {
        sentences: [
          {
            text: "席を 予約したい。",
          },
          {
            text: "新しい文。",
          },
        ],
      },
      {
        ...emptyContext,
        sentenceTexts: ["席を予約したい。"],
      },
    );
    assert.deepEqual(
      plan.sentences.map(s => s.duplicate !== null),
      [true, false],
    );
  });

  it("flags a grammar point that exists live, but not a dropped one", () => {
    const plan = planLessonImport(
      {
        grammar: [
          {
            title: "〜ておく",
          },
          {
            title: "〜ばかり",
          },
        ],
      },
      {
        ...emptyContext,
        grammarPoints: [
          {
            title: "〜ておく",
            nuance: null,
            status: "settled",
          },
          {
            title: "〜ばかり",
            nuance: null,
            status: "dropped",
          },
        ],
      },
    );
    assert.deepEqual(
      plan.grammar.map(g => g.duplicate !== null),
      [true, false],
    );
  });

  it("flags homework the lesson already has, ignoring case and spacing", () => {
    const plan = planLessonImport(
      {
        homework: [
          { title: "Exercises 3-5 on p. 42" },
          { title: "Write five sentences with 〜ながら" },
        ],
      },
      {
        ...emptyContext,
        homeworkTitles: ["exercises 3-5 on p.42"],
      },
    );
    assert.deepEqual(
      plan.homework.map(h => h.duplicate !== null),
      [true, false],
    );
  });

  it("offers the title only when the lesson has none", () => {
    assert.equal(
      planLessonImport(
        {
          title: "Restaurant role-play",
        },
        emptyContext,
      ).title,
      "Restaurant role-play",
    );
    assert.equal(
      planLessonImport(
        {
          title: "Restaurant role-play",
        },
        {
          ...emptyContext,
          title: "Lesson 4",
        },
      ).title,
      null,
    );
  });
});

test("POST /api/lessons/:id/import rejects a body outside the contract", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/lessons/00000000-0000-4000-8000-000000000000/import",
    payload: {
      words: [
        {
          reading: "よやく",
        },
      ],
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});
