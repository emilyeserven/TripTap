import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { StudyFeedbackEntry } from "@sentence-bank/types";

import { readRenshuuScheduleTerms } from "@sentence-bank/types";
import { buildApp } from "@/app";
import { renshuuMastery } from "@/services/discovery/profile";
import type { MasteryProfile } from "@/services/discovery/select";
import { analyzeSentence } from "@/services/grammar-analysis";
import type { VettedGrammarLookup } from "@/services/grammar-analysis/lookup";
import { fetchStudiedWords } from "@/services/renshuu/word-sync";
import { recordStudyFeedback, StudyFeedbackError, unitsOf, type FeedbackDeps } from "@/services/study-feedback";
import { applyFeedbackEvent } from "@/services/study-feedback/mastery";

const TE_SHIMAU = "00000000-0000-4000-8000-000000000001";
const NEW_POINT = "00000000-0000-4000-8000-000000000002";

const vetted: VettedGrammarLookup = async () => [{
  id: TE_SHIMAU,
  slug: "te-shimau",
  title: "〜てしまう",
}];
const analyze = (sentence: string) => analyzeSentence({
  sentence,
}, {
  lookup: vetted,
});

function profileOf(vocab: Record<string, number | "ignored" | "renshuu" | "queued"> = {}, grammar: Record<string, number> = {}): MasteryProfile {
  return {
    vocab: new Map(Object.entries(vocab).map(([lemma, v]) => [lemma, v === "ignored"
      ? {
        mastery: 0,
        ignored: true,
      }
      : v === "renshuu"
        ? {
          mastery: 0.6,
          inRenshuu: true,
        }
        : v === "queued"
          ? {
            mastery: 0.2,
            inQueue: true,
          }
          : {
            mastery: v,
          }])),
    grammar: new Map(Object.entries(grammar)),
  };
}

describe("study feedback: the mastery reducer", () => {
  const units = [
    {
      kind: "vocab" as const,
      lemma: "猫",
    },
    {
      kind: "vocab" as const,
      lemma: "魚",
    },
    {
      kind: "vocab" as const,
      lemma: "鯖",
    },
  ];

  it("easy pulls the target toward 0.9 and nudges the rest toward known", () => {
    const profile = profileOf({
      猫: 0.5,
      魚: 0.8,
    });
    const changes = applyFeedbackEvent(profile, {
      difficulty: "easy",
      target: units[0],
      units,
    });
    assert.deepEqual(changes.map(c => [c.role, c.before, c.after]), [
      ["target", 0.5, 0.62],
      ["other", 0.8, 0.81],
      ["other", 0, 0.05],
    ]);
    assert.equal(profile.vocab.get("猫")?.mastery, 0.62);
  });

  it("i+1 moves only the target, toward 0.6", () => {
    const profile = profileOf({
      猫: 0.9,
    });
    const changes = applyFeedbackEvent(profile, {
      difficulty: "i+1",
      target: units[0],
      units,
    });
    assert.deepEqual(changes.map(c => [c.role, c.after]), [["target", 0.81]]);
  });

  it("hard pulls the target toward 0.3 and blames the least-known other part", () => {
    const profile = profileOf({
      猫: 0.9,
      魚: 0.8,
      鯖: 0.75,
    });
    const changes = applyFeedbackEvent(profile, {
      difficulty: "hard",
      target: units[0],
      units,
    });
    assert.deepEqual(changes.map(c => [c.role, c.unit.kind === "vocab" ? c.unit.lemma : "", c.after]), [
      ["target", "猫", 0.72],
      ["blamed", "鯖", 0.675],
    ]);
  });

  it("reports a blamed unit even when it is already below 0.5, without raising it", () => {
    const profile = profileOf({
      猫: 0.9,
      魚: 0.8,
    });
    const changes = applyFeedbackEvent(profile, {
      difficulty: "hard",
      target: units[0],
      units,
    });
    assert.deepEqual(changes[1], {
      unit: units[2],
      role: "blamed",
      before: 0,
      after: 0,
    });
    assert.equal(profile.vocab.has("鯖"), false);
  });

  it("skips ignored words and counts a vetted grammar point as known by default", () => {
    const profile = profileOf({
      猫: "ignored",
    });
    const changes = applyFeedbackEvent(profile, {
      difficulty: "hard",
      target: {
        kind: "grammar",
        grammarPointId: TE_SHIMAU,
      },
      units: [units[0]],
    });
    assert.deepEqual(changes.map(c => [c.role, c.before, c.after]), [["target", 0.8, 0.65]]);
  });

  it("maps Renshuu's percent to mastery with a floor for studied words", () => {
    assert.equal(renshuuMastery(null), 0.6);
    assert.equal(renshuuMastery(85), 0.85);
    assert.equal(renshuuMastery(0), 0.3);
  });
});

function deps(saved: Omit<StudyFeedbackEntry, "id" | "createdAt">[], overrides: Partial<FeedbackDeps> = {}): FeedbackDeps {
  return {
    analyze,
    loadProfile: async () => profileOf({
      宿題: 0.8,
      電車: "renshuu",
    }),
    grammarPoints: async () => [
      {
        id: TE_SHIMAU,
        title: "〜てしまう",
        status: "settled",
      },
      {
        id: NEW_POINT,
        title: "〜ながら",
        status: "new",
      },
    ],
    save: async (row) => {
      saved.push(row);
      return {
        id: "fb-1",
        createdAt: "2026-12-04T00:00:00.000Z",
      };
    },
    ...overrides,
  };
}

describe("study feedback: recording a rating", () => {
  it("stores the sentence's units and reports what moved", async () => {
    const saved: Omit<StudyFeedbackEntry, "id" | "createdAt">[] = [];
    const result = await recordStudyFeedback({
      text: "宿題を忘れてしまった",
      ref: {
        source: "renshuu",
        externalId: "42",
      },
      difficulty: "hard",
      grammarPointId: TE_SHIMAU,
    }, deps(saved));
    assert.equal(saved.length, 1);
    assert.deepEqual(saved[0].units, [
      {
        kind: "vocab",
        lemma: "宿題",
      },
      {
        kind: "vocab",
        lemma: "忘れる",
      },
      {
        kind: "grammar",
        grammarPointId: TE_SHIMAU,
      },
    ]);
    assert.equal(saved[0].sentenceSource, "renshuu");
    assert.equal(saved[0].sentenceRef, "42");
    assert.deepEqual(result.changes.map(c => [c.role, c.label]), [
      ["target", "〜てしまう"],
      ["blamed", "忘れる"],
    ]);
    assert.deepEqual(result.suggestQueue, [{
      lemma: "忘れる",
      label: "忘れる",
    }], "the blamed word is in neither Renshuu nor the queue");
  });

  it("never suggests queueing a word that is already in Renshuu", async () => {
    const result = await recordStudyFeedback({
      text: "電車に乗る",
      difficulty: "hard",
      target: {
        kind: "vocab",
        lemma: "乗る",
      },
    }, deps([], {
      loadProfile: async () => profileOf({
        電車: "renshuu",
        乗る: 0.9,
      }),
    }));
    assert.equal(result.changes.find(c => c.role === "blamed")?.label, "電車");
    assert.deepEqual(result.suggestQueue, []);
  });

  it("refuses a target that isn't in the sentence, and grammar that isn't settled", async () => {
    await assert.rejects(recordStudyFeedback({
      text: "本を読む",
      difficulty: "easy",
      target: {
        kind: "vocab",
        lemma: "猫",
      },
    }, deps([])), StudyFeedbackError);
    await assert.rejects(recordStudyFeedback({
      text: "本を読む",
      difficulty: "easy",
      grammarPointId: NEW_POINT,
    }, deps([])), /not settled/);
    await assert.rejects(recordStudyFeedback({
      text: "本を読む",
      difficulty: "easy",
      grammarPointId: "00000000-0000-4000-8000-00000000ffff",
    }, deps([])), /No grammar point/);
  });

  it("lists each word and grammar point once", async () => {
    const units = unitsOf(await analyze("魚を食べて、また魚を食べてしまった"));
    assert.deepEqual(units.map(u => (u.kind === "vocab" ? u.lemma : u.grammarPointId)), ["魚", "食べる", TE_SHIMAU]);
  });
});

describe("Renshuu word sync: reading schedules", () => {
  it("reads a schedule page defensively", () => {
    assert.deepEqual(readRenshuuScheduleTerms({
      contents: {
        terms: [
          {
            id: 370,
            kanji_full: "食べる",
            hiragana_full: "たべる",
            user_data: {
              mastery_avg_perc: 140,
            },
          },
          {
            id: "9",
            hiragana_full: "これ",
          },
          {
            kanji_full: "no id",
          },
          "junk",
        ],
        total_pg: "3",
      },
    }), {
      terms: [
        {
          id: "370",
          kanji: "食べる",
          kana: "たべる",
          masteryPerc: 100,
        },
        {
          id: "9",
          kanji: null,
          kana: "これ",
          masteryPerc: null,
        },
      ],
      skipped: 2,
      totalPages: 3,
    });
    assert.equal(readRenshuuScheduleTerms({
      schedules: [],
    }), null, "no term list at all is unreadable, not empty");
    assert.deepEqual(readRenshuuScheduleTerms({
      terms: [],
    })?.terms, []);
  });

  it("pages through every vocab schedule and merges words studied in several", async () => {
    const calls: string[] = [];
    const pages: Record<string, unknown> = {
      "/v1/schedule": {
        schedules: [
          {
            id: 1,
            name: "Core",
            booktype: "vocab",
          },
          {
            id: 2,
            name: "Kanji",
            booktype: "kanji",
          },
          {
            id: 3,
            name: "Reading",
            booktype: "vocab",
          },
        ],
      },
      "/v1/schedule/1/list?group=studied&pg=1": {
        contents: {
          terms: [{
            id: 1,
            kanji_full: "猫",
            hiragana_full: "ねこ",
            user_data: {
              mastery_avg_perc: 90,
            },
          }],
          total_pg: 2,
        },
      },
      "/v1/schedule/1/list?group=studied&pg=2": {
        contents: {
          terms: [{
            id: 2,
            kanji_full: "犬",
            hiragana_full: "いぬ",
          }],
          total_pg: 2,
        },
      },
      "/v1/schedule/3/list?group=studied&pg=1": {
        contents: {
          terms: [{
            id: 1,
            kanji_full: "猫",
            hiragana_full: "ねこ",
          }],
        },
      },
      "/v1/schedule/3/list?group=studied&pg=2": {
        contents: {
          terms: [],
        },
      },
    };
    const result = await fetchStudiedWords("key", async (path) => {
      calls.push(path);
      return pages[path];
    });
    assert.ok(!calls.some(c => c.startsWith("/v1/schedule/2/")), "kanji schedules are not read");
    assert.deepEqual([...result.words.values()].map(w => [w.kanji, w.masteryPerc, w.scheduleIds]), [
      ["猫", 90, ["1", "3"]],
      ["犬", null, ["1"]],
    ]);
    assert.deepEqual(result.schedules.map(s => [s.name, s.words, s.pages]), [["Core", 2, 2], ["Reading", 0, 2]]);
  });

  it("fails rather than wiping the mirror when a page is unreadable", async () => {
    await assert.rejects(fetchStudiedWords("key", async path => (path === "/v1/schedule"
      ? {
        schedules: [{
          id: 1,
          name: "Core",
          booktype: "vocab",
        }],
      }
      : {
        error: "nope",
      })), /unreadable/);
  });
});

describe("study feedback: routes", () => {
  it("validates the body before doing any work", async () => {
    const app = await buildApp();
    for (const payload of [
      {},
      {
        text: "本を読む",
      },
      {
        text: "本を読む",
        difficulty: "medium",
      },
      {
        text: " ",
        difficulty: "easy",
      },
      {
        text: "本を読む",
        difficulty: "easy",
        target: {
          kind: "kanji",
          char: "本",
        },
      },
      {
        text: "本を読む",
        difficulty: "easy",
        grammarPointId: "not-a-uuid",
      },
    ]) {
      const res = await app.inject({
        method: "POST",
        url: "/api/study/feedback",
        payload,
      });
      assert.equal(res.statusCode, 400, JSON.stringify(payload));
    }
    const list = await app.inject({
      method: "GET",
      url: "/api/study/feedback?limit=0",
    });
    assert.equal(list.statusCode, 400);
    await app.close();
  });
});
