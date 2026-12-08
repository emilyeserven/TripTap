import type { MasteryProfile } from "@/services/discovery/select";
import type { VettedGrammarLookup } from "@/services/grammar-analysis/lookup";
import type { FeedbackDeps } from "@/services/study-feedback";
import type { StudyFeedbackEntry } from "@sentence-bank/types";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildApp } from "@/app";
import { lookUpUnknownRenshuuWords, unknownWordsForRenshuu } from "@/services/discovery/profile";
import { analyzeSentence } from "@/services/grammar-analysis";
import { RenshuuUnavailableError } from "@/services/renshuu/errors";
import { lookUpUncachedRenshuuWords, resetRenshuuLookupPause } from "@/services/renshuu/word-cache";
import { recordStudyFeedback, StudyFeedbackError, unitsOf } from "@/services/study-feedback";
import { applyFeedbackEvent } from "@/services/study-feedback/mastery";

const TE_SHIMAU = "00000000-0000-4000-8000-000000000001";
const NEW_POINT = "00000000-0000-4000-8000-000000000002";

const vetted: VettedGrammarLookup = async () => [
  {
    id: TE_SHIMAU,
    slug: "te-shimau",
    title: "〜てしまう",
  },
];
const analyze = (sentence: string) =>
  analyzeSentence(
    {
      sentence,
    },
    {
      lookup: vetted,
    },
  );

function profileOf(
  vocab: Record<string, number | "ignored" | "renshuu" | "queued"> = {},
  grammar: Record<string, number> = {},
): MasteryProfile {
  return {
    vocab: new Map(
      Object.entries(vocab).map(([lemma, v]) => [
        lemma,
        v === "ignored"
          ? {
              mastery: 0,
              ignored: true,
            }
          : v === "renshuu"
            ? {
                mastery: 1,
                inRenshuu: true,
              }
            : v === "queued"
              ? {
                  mastery: 0.2,
                  inQueue: true,
                }
              : {
                  mastery: v,
                },
      ]),
    ),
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
    assert.deepEqual(
      changes.map(c => [c.role, c.before, c.after]),
      [
        ["target", 0.5, 0.62],
        ["other", 0.8, 0.81],
        ["other", 0, 0.05],
      ],
    );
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
    assert.deepEqual(
      changes.map(c => [c.role, c.after]),
      [["target", 0.81]],
    );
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
    assert.deepEqual(
      changes.map(c => [c.role, c.unit.kind === "vocab" ? c.unit.lemma : "", c.after]),
      [
        ["target", "猫", 0.72],
        ["blamed", "鯖", 0.675],
      ],
    );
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
    assert.deepEqual(
      changes.map(c => [c.role, c.before, c.after]),
      [["target", 0.8, 0.65]],
    );
  });
});

function deps(
  saved: Omit<StudyFeedbackEntry, "id" | "createdAt">[],
  overrides: Partial<FeedbackDeps> = {},
): FeedbackDeps {
  return {
    analyze,
    loadProfile: async () =>
      profileOf({
        宿題: 0.8,
        電車: "renshuu",
      }),
    lookUpWords: async (_lemmas, profile) => profile,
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
    save: async row => {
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
    const result = await recordStudyFeedback(
      {
        text: "宿題を忘れてしまった",
        ref: {
          source: "renshuu",
          externalId: "42",
        },
        difficulty: "hard",
        grammarPointId: TE_SHIMAU,
      },
      deps(saved),
    );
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
    assert.deepEqual(
      result.changes.map(c => [c.role, c.label]),
      [
        ["target", "〜てしまう"],
        ["blamed", "忘れる"],
      ],
    );
    assert.deepEqual(
      result.suggestQueue,
      [
        {
          lemma: "忘れる",
          label: "忘れる",
        },
      ],
      "the blamed word is in neither Renshuu nor the queue",
    );
  });

  it("never suggests queueing a word that is already in Renshuu", async () => {
    const result = await recordStudyFeedback(
      {
        text: "電車に乗る",
        difficulty: "hard",
        target: {
          kind: "vocab",
          lemma: "乗る",
        },
      },
      deps([], {
        loadProfile: async () =>
          profileOf({
            電車: "renshuu",
            乗る: 0.9,
          }),
      }),
    );
    assert.equal(result.changes.find(c => c.role === "blamed")?.label, "電車");
    assert.deepEqual(result.suggestQueue, []);
  });

  it("refuses a target that isn't in the sentence, and grammar that isn't settled", async () => {
    await assert.rejects(
      recordStudyFeedback(
        {
          text: "本を読む",
          difficulty: "easy",
          target: {
            kind: "vocab",
            lemma: "猫",
          },
        },
        deps([]),
      ),
      StudyFeedbackError,
    );
    await assert.rejects(
      recordStudyFeedback(
        {
          text: "本を読む",
          difficulty: "easy",
          grammarPointId: NEW_POINT,
        },
        deps([]),
      ),
      /not settled/,
    );
    await assert.rejects(
      recordStudyFeedback(
        {
          text: "本を読む",
          difficulty: "easy",
          grammarPointId: "00000000-0000-4000-8000-00000000ffff",
        },
        deps([]),
      ),
      /No grammar point/,
    );
  });

  it("lists each word and grammar point once", async () => {
    const units = unitsOf(await analyze("魚を食べて、また魚を食べてしまった"));
    assert.deepEqual(
      units.map(u => (u.kind === "vocab" ? u.lemma : u.grammarPointId)),
      ["魚", "食べる", TE_SHIMAU],
    );
  });
});

describe("Renshuu words: looked up as they are met", () => {
  const studying = (term: string) => ({
    term,
    status: "studying" as const,
    wordId: "1",
    checkedAt: new Date(),
  });

  it("asks only about unknown words, most frequent first, and applies what Renshuu studies", async () => {
    const profile = profileOf({
      宿題: 0.8,
      電車: "renshuu",
    });
    profile.vocab.set("傘", {
      mastery: 0.2,
      inQueue: true,
    });
    profile.vocab.set("鳥", {
      mastery: 0,
      ignored: true,
    });
    assert.deepEqual(
      unknownWordsForRenshuu(["机", "宿題", "電車", "傘", "鳥", "猫", "机", "する"], profile),
      ["机", "猫"],
      "known, queued, blocked (won't study), Renshuu and core words are not asked about",
    );
    let asked: string[] = [];
    const next = await lookUpUnknownRenshuuWords(["机", "猫"], profile, async terms => {
      asked = terms;
      return [
        studying("机"),
        {
          ...studying("猫"),
          status: "not_found" as const,
        },
      ];
    });
    assert.deepEqual(asked, ["机", "猫"]);
    assert.equal(next.vocab.get("机")?.mastery, 1, "a word studied in Renshuu counts as known");
    assert.equal(next.vocab.get("机")?.inRenshuu, true);
    assert.equal(next.vocab.get("猫"), undefined, "not found changes nothing");
    assert.equal(profile.vocab.get("机"), undefined, "the given profile is not changed");
    assert.equal(
      await lookUpUnknownRenshuuWords(["机"], profile, async () => {
        throw new Error("down");
      }),
      profile,
      "a failed lookup leaves the profile as it was",
    );
  });

  it("looks up only words without a fresh cache entry, a few per call, and pauses after a 429", async () => {
    resetRenshuuLookupPause();
    const now = Date.parse("2026-12-04T00:00:00Z");
    const asked: string[] = [];
    const stored: string[] = [];
    const run = (terms: string[], fail = false) =>
      lookUpUncachedRenshuuWords(terms, {
        now,
        max: 2,
        apiKey: async () => "key",
        load: async () => [
          {
            ...studying("本"),
            checkedAt: new Date(now - 60_000),
          },
          {
            ...studying("机"),
            checkedAt: new Date(now - 400 * 24 * 3_600_000),
          },
          {
            ...studying("猫"),
            status: "available" as const,
            checkedAt: new Date(now - 8 * 24 * 3_600_000),
          },
        ],
        lookup: async word => {
          asked.push(word.term);
          if (fail) throw new RenshuuUnavailableError("Renshuu returned 429");
          return word.term === "謎"
            ? null
            : {
                status: "studying",
                wordId: "9",
              };
        },
        store: async entries => {
          stored.push(...entries.map(e => e.term));
        },
      });
    const found = await run(["本", "机", "猫", "謎", "犬"]);
    assert.deepEqual(
      asked.sort(),
      ["猫", "謎"],
      "fresh 本 and studied 机 (kept for good) are skipped; only two per call",
    );
    assert.deepEqual(stored, ["猫"], "an unreadable answer is not stored");
    assert.deepEqual(
      found.map(f => [f.term, f.status]),
      [["猫", "studying"]],
    );

    asked.length = 0;
    assert.deepEqual(await run(["犬"], true), []);
    assert.deepEqual(await run(["犬"]), [], "paused after a 429");
    assert.deepEqual(asked, ["犬"]);
    resetRenshuuLookupPause();
    assert.deepEqual(
      await lookUpUncachedRenshuuWords(["犬"], {
        apiKey: async () => null,
      }),
      [],
      "no key, no lookups",
    );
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
