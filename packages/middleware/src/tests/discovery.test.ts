import type { DiscoverDeps } from "@/services/discovery";
import type { Candidate, DiscoveryTarget, MasteryProfile } from "@/services/discovery/select";
import type { PoolFetcher } from "@/services/discovery/sources";
import type { VettedGrammarLookup } from "@/services/grammar-analysis/lookup";
import type { DiscoverySentence, DiscoverySource } from "@sentence-bank/types";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isBaselineGrammar,
  isOverlySimple,
  parseQuota,
  parseSimpleGrammar,
} from "@sentence-bank/types";

import { buildApp } from "@/app";
import { DiscoveryError, discoverIPlusOne } from "@/services/discovery";
import { applyOverride, parseProfileOverride } from "@/services/discovery/profile";
import { assessCandidate, fillQuotas, lengthFit } from "@/services/discovery/select";
import { likePattern } from "@/services/discovery/sources";
import { analyzeSentence } from "@/services/grammar-analysis";
import { RULE_JLPT } from "@/services/grammar-analysis/rule-levels";
import { RULES } from "@/services/grammar-analysis/rules";

const TE_SHIMAU = "gp-te-shimau";
const TAI = "gp-tai";

const vetted: VettedGrammarLookup = async () => [
  {
    id: TE_SHIMAU,
    slug: "te-shimau",
    title: "〜てしまう",
  },
  {
    id: TAI,
    slug: "tai",
    title: "〜たい",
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
  vocab: Record<string, number | "ignored" | "queued"> = {},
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
          : v === "queued"
            ? {
                mastery: 0.2,
                inQueue: true,
                meaning: "apple",
              }
            : {
                mastery: v,
              },
      ]),
    ),
    grammar: new Map(Object.entries(grammar)),
  };
}

const vocabTarget = (lemma: string): DiscoveryTarget => ({
  kind: "vocab",
  lemma,
  label: lemma,
});
const grammarTarget: DiscoveryTarget = {
  kind: "grammar",
  grammarPointId: TE_SHIMAU,
  label: "〜てしまう",
};

describe("i+1 discovery: quota and override parsing", () => {
  it("parses source:count pairs and rejects anything else", () => {
    assert.deepEqual(parseQuota("renshuu:3,tatoeba:2"), {
      quota: {
        renshuu: 3,
        tatoeba: 2,
      },
    });
    assert.deepEqual(parseQuota("bank:2, renshuu:0"), {
      quota: {
        bank: 2,
      },
    });
    assert.ok("error" in parseQuota("ai-lesson:2"), "ai-lesson is a fallback, not a quota");
    assert.ok("error" in parseQuota("renshuu:11"));
    assert.ok("error" in parseQuota("renshuu"));
    assert.ok("error" in parseQuota("renshuu:0"));
  });

  it("parses a mastery override and refuses bad values", () => {
    assert.deepEqual(parseProfileOverride('{"vocab":{"走る":0.9}}'), {
      override: {
        vocab: {
          走る: 0.9,
        },
      },
    });
    assert.ok("error" in parseProfileOverride("not json"));
    assert.ok("error" in parseProfileOverride('{"vocab":{"走る":2}}'));
    assert.ok("error" in parseProfileOverride('{"kanji":{}}'));
    assert.ok("error" in parseProfileOverride("[1]"));
  });

  it("matches conjugated forms in the local pools", () => {
    assert.equal(likePattern("食べる"), "%食べ%");
    assert.equal(likePattern("てしまう"), "%てしま%");
    assert.equal(likePattern("100%"), "%100\\%%");
  });

  it("prefers the comfortable 8–25 character band", () => {
    assert.equal(lengthFit(12), 1);
    assert.ok(lengthFit(4) < 1);
    assert.ok(lengthFit(60) < lengthFit(30));
  });
});

describe("i+1 discovery: what is new in a sentence", () => {
  it("passes a sentence whose only unknown is the target word", async () => {
    const result = assessCandidate(
      await analyze("りんごを食べる"),
      vocabTarget("りんご"),
      profileOf({
        りんご: "queued",
      }),
    );
    assert.ok(result);
    assert.equal(result.plusN, 1);
    const [target] = result.newParts;
    assert.equal(target.role, "target");
    assert.equal(target.span.text, "りんご");
    assert.equal(target.inQueue, true);
    assert.equal(target.status, "new");
    assert.match(target.label, /apple/);
  });

  it("reports an unknown extra word with its span, once per lemma", async () => {
    const result = assessCandidate(
      await analyze("猫が魚を食べて、また魚を見た"),
      vocabTarget("猫"),
      profileOf(),
    );
    assert.ok(result);
    assert.equal(result.plusN, 2);
    assert.deepEqual(
      result.newParts.map(p => p.role),
      ["target", "extra"],
    );
    assert.deepEqual(result.newParts[1].unit, {
      kind: "vocab",
      lemma: "魚",
    });
    assert.equal(result.newParts[1].status, "new");
    assert.equal(result.newParts[1].span.text, "魚");
  });

  it("ignores ejected or blocklisted words", async () => {
    const result = assessCandidate(
      await analyze("猫が魚を食べた"),
      vocabTarget("猫"),
      profileOf({
        魚: "ignored",
      }),
    );
    assert.equal(result?.plusN, 1);
  });

  it("finds a grammar target and still counts the words inside it", async () => {
    const unknownVerb = assessCandidate(
      await analyze("宿題を忘れてしまった"),
      grammarTarget,
      profileOf({
        宿題: 0.8,
      }),
    );
    assert.ok(unknownVerb);
    assert.equal(unknownVerb.newParts[0].span.text, "忘れてしまっ");
    assert.deepEqual(
      unknownVerb.newParts.slice(1).map(p => p.unit),
      [
        {
          kind: "vocab",
          lemma: "忘れる",
        },
      ],
    );

    const allKnown = assessCandidate(
      await analyze("宿題を忘れてしまった"),
      grammarTarget,
      profileOf({
        宿題: 0.8,
        忘れる: 0.9,
      }),
    );
    assert.equal(allKnown?.plusN, 1);
    assert.equal(allKnown?.coverage, 1, "grammar isn't a word, so every word is known");
  });

  it("counts a goal grammar point being learned as an extra part", async () => {
    const result = assessCandidate(
      await analyze("りんごを食べてしまいたい"),
      vocabTarget("りんご"),
      profileOf(
        {},
        {
          [TAI]: 0.5,
        },
      ),
    );
    assert.ok(result);
    assert.deepEqual(
      result.newParts.map(p => p.unit.kind),
      ["vocab", "grammar"],
    );
    assert.equal(result.newParts[1].label, "〜たい");
  });

  it("returns null when the target isn't in the sentence", async () => {
    assert.equal(assessCandidate(await analyze("本を読む"), grammarTarget, profileOf()), null);
    assert.equal(assessCandidate(await analyze("本を読む"), vocabTarget("猫"), profileOf()), null);
  });

  it("lets an override lower even a core word", async () => {
    const base = profileOf();
    const result = assessCandidate(
      await analyze("猫を見る"),
      vocabTarget("猫"),
      applyOverride(base, {
        vocab: {
          見る: 0.1,
        },
      }),
    );
    assert.equal(result?.plusN, 2);
    assert.equal(base.vocab.has("見る"), false, "the override is a copy");
  });
});

function found(text: string, score: number, plusN = 1, simple = false): DiscoverySentence {
  return {
    source: "bank",
    ref: {
      source: "bank",
      id: text,
    },
    text,
    reading: null,
    translation: null,
    newParts: [],
    plusN,
    coverage: 1,
    score,
    simple,
    grammar: [],
    unvettedRules: [],
    license: null,
    fallback: false,
  };
}

describe("i+1 discovery: overly simple sentences", () => {
  it("is short, or has almost nothing around the target", () => {
    assert.equal(
      isOverlySimple({
        text: "パンを食べる。",
        contextWords: 1,
        otherGrammar: 1,
      }),
      true,
      "7 characters or fewer, punctuation not counted",
    );
    assert.equal(
      isOverlySimple({
        text: "昨日の夜にパンを食べた",
        contextWords: 1,
        otherGrammar: 0,
      }),
      true,
      "one other word and no other grammar",
    );
    assert.equal(
      isOverlySimple({
        text: "昨日の夜にパンを食べた",
        contextWords: 2,
        otherGrammar: 0,
      }),
      false,
    );
    assert.equal(
      isOverlySimple({
        text: "昨日の夜にパンを食べた",
        contextWords: 1,
        otherGrammar: 1,
      }),
      false,
    );
  });

  it("is judged from the analysis, whatever the learner knows", async () => {
    const bare = assessCandidate(await analyze("宿題を忘れてしまった"), grammarTarget, profileOf());
    assert.equal(bare?.simple, false, "宿題 and 忘れる are two words of context");
    const short = assessCandidate(await analyze("本を読む"), vocabTarget("読む"), profileOf());
    assert.equal(short?.simple, true);
    const rich = assessCandidate(
      await analyze("毎朝、駅の近くの喫茶店で新聞を読む"),
      vocabTarget("読む"),
      profileOf(),
    );
    assert.equal(rich?.simple, false);
  });

  it("doesn't count grammar in the simple baseline as context", async () => {
    const analysis = await analyze("雑誌を読みたいです");
    const strict = assessCandidate(analysis, vocabTarget("読む"), profileOf());
    assert.equal(strict?.simple, false, "〜たい counts as other grammar with no baseline");
    const n5 = assessCandidate(
      analysis,
      vocabTarget("読む"),
      profileOf(),
      r => RULE_JLPT[r.slug] === "N5",
    );
    assert.equal(n5?.simple, true, "〜たい is N5, so only 雑誌 is left around the target");
  });

  it("parses the simple-grammar baseline", () => {
    assert.deepEqual(parseSimpleGrammar("n5"), {
      baseline: {
        level: "N5",
        points: [],
      },
    });
    assert.deepEqual(parseSimpleGrammar("N4, te-shimau"), {
      baseline: {
        level: "N4",
        points: ["te-shimau"],
      },
    });
    assert.deepEqual(parseSimpleGrammar("none"), {
      baseline: {
        level: null,
        points: [],
      },
    });
    assert.ok("error" in parseSimpleGrammar("n5,n4"));
    assert.ok("error" in parseSimpleGrammar("none,n5"));
    assert.ok("error" in parseSimpleGrammar(" , "));

    const n4 = {
      level: "N4" as const,
      points: ["gp-x"],
    };
    assert.equal(
      isBaselineGrammar(n4, {
        slug: "tai",
        grammarPointId: "a",
        level: "N5",
      }),
      true,
      "easier than the baseline",
    );
    assert.equal(
      isBaselineGrammar(n4, {
        slug: "beki",
        grammarPointId: "b",
        level: "N3",
      }),
      false,
    );
    assert.equal(
      isBaselineGrammar(n4, {
        slug: "beki",
        grammarPointId: "gp-x",
        level: "N3",
      }),
      true,
      "named outright",
    );
    assert.equal(
      isBaselineGrammar(n4, {
        slug: "new-rule",
        grammarPointId: "c",
        level: null,
      }),
      false,
      "no level, not named",
    );
  });

  it("gives a JLPT level only to rules that exist, and one to every rule", () => {
    const slugs = new Set(RULES.map(r => r.slug));
    assert.deepEqual(
      Object.keys(RULE_JLPT).filter(s => !slugs.has(s)),
      [],
    );
    assert.deepEqual(
      [...slugs].filter(s => !(s in RULE_JLPT)),
      [],
    );
  });

  it("keeps at most one with limit-one and none with exclude, filling from the next in line", () => {
    const passing = new Map<DiscoverySource, DiscoverySentence[]>([
      ["renshuu", [found("a", 0.9, 1, true), found("b", 0.8, 1, true), found("c", 0.5)]],
      ["tatoeba", [found("d", 0.95, 1, true), found("e", 0.4)]],
      ["ai-lesson", [found("f", 0.3, 1, true)]],
    ]);
    const quota = {
      renshuu: 2,
      tatoeba: 2,
    };

    const all = fillQuotas(passing, quota);
    assert.deepEqual(
      all.sentences.map(s => s.text),
      ["d", "a", "b", "e"],
    );
    assert.equal(all.simpleSkipped, 0);

    const one = fillQuotas(passing, quota, undefined, "limit-one");
    assert.deepEqual(
      one.sentences.map(s => s.text),
      ["a", "c", "e"],
    );
    assert.equal(one.simpleSkipped, 3, "b, d and the fallback f");
    assert.deepEqual(
      one.shortfall.map(s => [s.source, s.got]),
      [["tatoeba", 1]],
    );

    const none = fillQuotas(passing, quota, undefined, "exclude");
    assert.deepEqual(
      none.sentences.map(s => s.text),
      ["c", "e"],
    );
    assert.equal(none.simpleSkipped, 4, "the fallback's simple sentence is left out too");
  });
});

describe("i+1 discovery: filling quotas", () => {
  it("takes the best per source, reports gaps and fills them from AI lessons last", () => {
    const { sentences, shortfall } = fillQuotas(
      new Map([
        ["renshuu", [found("a", 0.5), found("b", 0.9), found("c", 0.7)]],
        ["tatoeba", [found("d", 0.8)]],
        ["ai-lesson", [found("e", 0.99), found("f", 0.1)]],
      ]),
      {
        renshuu: 2,
        tatoeba: 2,
        bank: 1,
      },
      new Map([["bank", "unavailable"]]),
    );
    assert.deepEqual(
      sentences.map(s => s.text),
      ["b", "d", "c", "e", "f"],
    );
    assert.deepEqual(
      sentences.map(s => s.fallback),
      [false, false, false, true, true],
    );
    assert.deepEqual(shortfall, [
      {
        source: "tatoeba",
        wanted: 2,
        got: 1,
        reason: "not-enough-matches",
      },
      {
        source: "bank",
        wanted: 1,
        got: 0,
        reason: "unavailable",
      },
    ]);
  });
});

function pool(...texts: string[]): PoolFetcher {
  return async () => ({
    ok: true,
    candidates: texts.map((text, i): Candidate => ({
      source: "renshuu",
      ref: {
        source: "renshuu",
        externalId: String(i),
      },
      text,
      reading: null,
      translation: null,
      license: null,
    })),
  });
}

const points = async () => [
  {
    id: TE_SHIMAU,
    title: "〜てしまう",
    status: "settled" as const,
    ruleSlug: "te-shimau",
    tagId: null,
  },
  {
    id: "gp-unlinked",
    title: "〜のに",
    status: "settled" as const,
    ruleSlug: null,
    tagId: null,
  },
  {
    id: "gp-new",
    title: "〜ながら",
    status: "new" as const,
    ruleSlug: "nagara",
    tagId: null,
  },
];

function deps(overrides: Partial<DiscoverDeps> = {}): DiscoverDeps {
  return {
    pools: {
      "renshuu": pool("宿題を忘れてしまった", "本を読む", "宿題を忘れてしまった"),
      "tatoeba": async () => ({
        ok: false,
        reason: "unavailable",
      }),
      "bank": pool(),
      "ai-lesson": pool(),
    },
    loadProfile: async () =>
      profileOf({
        宿題: 0.8,
      }),
    lookUpWords: async (_lemmas, profile) => profile,
    grammarPoints: points,
    analyze,
    ...overrides,
  };
}

describe("i+1 discovery: the whole call", () => {
  it("resolves a grammar target by slug and reports what it could not fill", async () => {
    const result = await discoverIPlusOne(
      {
        target: "te-shimau",
      },
      deps(),
    );
    assert.deepEqual(result.target, {
      kind: "grammar",
      id: TE_SHIMAU,
      label: "〜てしまう",
      search: "てしまう",
    });
    assert.equal(
      result.sentences.length,
      1,
      "duplicates collapse, sentences without the target drop out",
    );
    assert.equal(result.sentences[0].plusN, 2);
    assert.equal(result.sentences[0].grammar[0].readings[0].slug, "te-shimau");
    assert.deepEqual(
      result.shortfall.map(s => [s.source, s.got, s.reason]),
      [
        ["renshuu", 1, "not-enough-matches"],
        ["tatoeba", 0, "unavailable"],
      ],
    );
    assert.deepEqual(result.examined, {
      "renshuu": 3,
      "ai-lesson": 0,
    });
  });

  it("searches a two-part point by its rule's search text, not the parts run together", async () => {
    const result = await discoverIPlusOne(
      {
        target: "gp-nakanaka",
      },
      deps({
        grammarPoints: async () => [
          {
            id: "gp-nakanaka",
            title: "なかなか ... ない",
            status: "settled" as const,
            ruleSlug: "nakanaka-nai",
            tagId: null,
          },
        ],
        pools: {
          "renshuu": pool("彼はなかなか来ない。", "なかなかいいね。"),
          "tatoeba": pool(),
          "bank": pool(),
          "ai-lesson": pool(),
        },
        loadProfile: async () =>
          profileOf({
            彼: 0.9,
            来る: 0.9,
          }),
        analyze: sentence =>
          analyzeSentence(
            {
              sentence,
            },
            {
              lookup: async () => [
                {
                  id: "gp-nakanaka",
                  slug: "nakanaka-nai",
                  title: "なかなか ... ない",
                },
              ],
            },
          ),
      }),
    );
    assert.equal(result.target.search, "なかなか");
    assert.deepEqual(
      result.sentences.map(s => s.text),
      ["彼はなかなか来ない。"],
      "なかなか without a negative is not the point",
    );
    assert.equal(result.sentences[0].grammar[0].readings[0].slug, "nakanaka-nai");
  });

  it("names the provider of every sentence", async () => {
    const result = await discoverIPlusOne(
      {
        target: "te-shimau",
        quota: "renshuu:1",
      },
      deps(),
    );
    assert.deepEqual(
      result.sentences.map(s => s.source),
      ["renshuu"],
    );

    const fallback = await discoverIPlusOne(
      {
        target: "te-shimau",
        quota: "bank:1",
      },
      deps({
        pools: {
          ...deps().pools,
          "ai-lesson": pool("宿題を忘れてしまった"),
        },
      }),
    );
    assert.deepEqual(
      fallback.sentences.map(s => [s.source, s.fallback]),
      [["ai-lesson", true]],
    );
  });

  it("is strict i+1 with maxUnknown=1, and an override can make it pass", async () => {
    const strict = await discoverIPlusOne(
      {
        target: "〜てしまう",
        maxUnknown: 1,
      },
      deps(),
    );
    assert.equal(strict.sentences.length, 0);

    const known = await discoverIPlusOne(
      {
        target: "〜てしまう",
        maxUnknown: 1,
        profileOverride: '{"vocab":{"忘れる":0.9}}',
      },
      deps(),
    );
    assert.equal(known.sentences.length, 1);
    assert.equal(known.profile.overridden, true);
  });

  it("drops overly simple sentences on request", async () => {
    const withShort = deps({
      pools: {
        ...deps().pools,
        renshuu: pool("宿題を忘れてしまった", "忘れてしまった"),
      },
    });
    const all = await discoverIPlusOne(
      {
        target: "te-shimau",
      },
      withShort,
    );
    assert.deepEqual(
      all.sentences.map(s => [s.text, s.simple]),
      [
        ["宿題を忘れてしまった", false],
        ["忘れてしまった", true],
      ],
    );
    assert.equal(all.simple, "include");

    const excluded = await discoverIPlusOne(
      {
        target: "te-shimau",
        simple: "exclude",
      },
      withShort,
    );
    assert.deepEqual(
      excluded.sentences.map(s => s.text),
      ["宿題を忘れてしまった"],
    );
    assert.equal(excluded.simpleSkipped, 1);
    assert.deepEqual(excluded.simpleGrammar, {
      level: "N5",
      points: [],
    });
  });

  it("judges simplicity against the simpleGrammar baseline", async () => {
    const reading = deps({
      pools: {
        ...deps().pools,
        renshuu: pool("雑誌を読みたいです"),
      },
    });
    const n5 = await discoverIPlusOne(
      {
        target: "読む",
        simple: "exclude",
      },
      reading,
    );
    assert.equal(n5.sentences.length, 0, "〜たい is N5, so the sentence is simple by default");
    const none = await discoverIPlusOne(
      {
        target: "読む",
        simple: "exclude",
        simpleGrammar: "none",
      },
      reading,
    );
    assert.equal(none.sentences.length, 1);
    await assert.rejects(
      discoverIPlusOne(
        {
          target: "読む",
          simpleGrammar: "n5,n3",
        },
        reading,
      ),
      (err: unknown) => err instanceof DiscoveryError && err.statusCode === 400,
    );
  });

  it("treats anything that isn't a grammar point as a word, by dictionary form", async () => {
    const result = await discoverIPlusOne(
      {
        target: "忘れた",
      },
      deps(),
    );
    assert.equal(result.target.kind, "vocab");
    assert.equal(result.target.label, "忘れる");
    assert.equal(result.target.search, "忘れる");

    const compound = await discoverIPlusOne(
      {
        target: "日本語",
        targetKind: "vocab",
      },
      deps(),
    );
    assert.equal(compound.target.label, "日本語", "a compound is not cut down to its first part");
  });

  it("refuses grammar targets it can't verify", async () => {
    await assert.rejects(
      discoverIPlusOne(
        {
          target: "〜のに",
        },
        deps(),
      ),
      (err: unknown) => err instanceof DiscoveryError && err.statusCode === 422,
    );
    await assert.rejects(
      discoverIPlusOne(
        {
          target: "gp-new",
          targetKind: "grammar",
        },
        deps(),
      ),
      (err: unknown) => err instanceof DiscoveryError && err.statusCode === 422,
    );
    await assert.rejects(
      discoverIPlusOne(
        {
          target: "そもそも",
          targetKind: "grammar",
        },
        deps(),
      ),
      (err: unknown) => err instanceof DiscoveryError && err.statusCode === 404,
    );
    await assert.rejects(
      discoverIPlusOne(
        {
          target: "te-shimau",
          quota: "anki:2",
        },
        deps(),
      ),
      (err: unknown) => err instanceof DiscoveryError && err.statusCode === 400,
    );
  });
});

describe("i+1 discovery: route", () => {
  it("validates the query before doing any work", async () => {
    const app = await buildApp();
    for (const url of [
      "/api/discovery/i-plus-one",
      "/api/discovery/i-plus-one?target=%20",
      "/api/discovery/i-plus-one?target=x&maxUnknown=5",
      "/api/discovery/i-plus-one?target=x&quota=renshuu:20",
      "/api/discovery/i-plus-one?target=x&profileOverride=nope",
      "/api/discovery/i-plus-one?target=x&simple=some",
    ]) {
      const res = await app.inject({
        method: "GET",
        url,
      });
      assert.equal(res.statusCode, 400, url);
      assert.ok(res.json().message, url);
    }
    await app.close();
  });
});
