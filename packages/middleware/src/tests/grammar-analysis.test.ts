import assert from "node:assert/strict";
import { describe, it, test } from "node:test";

import type { AnalyzedToken } from "@sentence-bank/types";

import { buildApp } from "@/app";
import { analyzeSentence, TokenizerUnavailable } from "@/services/grammar-analysis";
import { findHits, resolveOverlaps, type GrammarRule } from "@/services/grammar-analysis/dsl";
import type { VettedGrammarLookup } from "@/services/grammar-analysis/lookup";
import { RULES } from "@/services/grammar-analysis/rules";
import { mapConjForm, normalizeText, tokenize } from "@/services/nlp/tokenize";

/** Pretend every rule has a vetted point, with a predictable id. */
const allVetted: VettedGrammarLookup = async () => RULES.map(r => ({
  id: `gp-${r.slug}`,
  slug: r.slug,
  title: r.title,
}));

async function slugsIn(sentence: string): Promise<string[]> {
  const result = await analyzeSentence({
    sentence,
  }, {
    lookup: allVetted,
  });
  return result.matches.map(m => m.readings[0].slug).sort();
}

/**
 * The gold set: real sentences through the real kuromoji dictionary, and the exact set of points each
 * should yield. A rule change that drops or adds a point here fails loudly.
 */
const GOLD: [string, string[]][] = [
  ["ケーキを全部食べてしまった。", ["te-shimau"]],
  ["宿題を忘れちゃった", ["te-shimau"]],
  ["本を読んじゃった", ["te-shimau"]],
  ["雨が降っているらしい", ["rashii", "te-iru"]],
  ["今ご飯を食べてる", ["te-iru"]],
  ["明日のために読んでおく", ["te-oku"]],
  ["一度書いてみる", ["te-miru"]],
  ["ここに名前を書いてください", ["te-kudasai"]],
  ["友達が手伝ってくれた", ["te-kureru"]],
  ["家に帰ってから勉強する", ["te-kara"]],
  ["この本を読んでもいいですか", ["te-mo-ii"]],
  ["寒くても行く", ["te-mo"]],
  ["ここで写真を撮ってはいけない", ["te-wa-ikenai"]],
  ["もう寝なければならない", ["nakereba-naranai"]],
  ["もっと勉強しなければいけません", ["masu", "nakereba-naranai"]],
  ["明日は早く行かなきゃ", ["nakereba-naranai"]],
  ["宿題をしなくちゃ", ["nakereba-naranai"]],
  ["日本に行きたいです", ["tai"]],
  ["音楽を聴きながら勉強する", ["nagara"]],
  ["富士山に登ったことがある", ["ta-koto-ga-aru"]],
  ["ピアノを弾くことができる", ["koto-ga-dekiru"]],
  ["来年日本に行こうと思う", ["volitional", "you-to-omou"]],
  ["一緒に行こう", ["volitional"]],
  ["家に帰ったら電話する", ["tara"]],
  ["早く行けば間に合う", ["ba-conditional"]],
  ["雨だから行かない", ["kara-reason"]],
  ["雨なので行かない", ["node"]],
  ["寝る前に歯を磨く", ["mae-ni"]],
  ["ご飯を食べた後で散歩する", ["ta-ato-de"]],
  ["来年結婚するつもりだ", ["tsumori"]],
  ["早く寝た方がいい", ["hou-ga-ii"]],
  ["明日は雨が降るかもしれない", ["kamoshirenai"]],
  ["明日は晴れるでしょう", ["deshou"]],
  ["彼は来るだろう", ["deshou"]],
  ["昨日は食べすぎた", ["sugiru"]],
  ["この部屋は静かすぎる", ["sugiru"]],
  ["この本は読みやすい", ["yasui-nikui"]],
  ["彼はもう来るはずだ", ["hazu"]],
  ["日本語が話せるようになった", ["you-ni-naru"]],
  ["週末は映画を見たり本を読んだりする", ["tari-tari", "tari-tari"]],
  ["日本という国", ["to-iu"]],
  ["毎日学校に行きます", ["masu"]],
  ["猫が好きだ", []],
];

describe("gold sentences", () => {
  for (const [sentence, expected] of GOLD) {
    it(`${sentence} → ${expected.join(", ") || "(none)"}`, async () => {
      assert.deepEqual(await slugsIn(sentence), [...expected].sort());
    });
  }
});

test("the vetting gate: with no vetted points, nothing is returned as a grammar point", async () => {
  const result = await analyzeSentence({
    sentence: "ケーキを全部食べてしまった。",
  }, {
    lookup: async () => [],
  });
  assert.deepEqual(result.matches, []);
  const unvetted = result.unrecognized.filter(u => u.reason === "point-not-vetted");
  assert.deepEqual(unvetted.map(u => u.ruleSlug), ["te-shimau"]);
  assert.equal(unvetted[0].span.text, "食べてしまっ");
});

test("only the vetted subset is linked; the rest stays unrecognized", async () => {
  const result = await analyzeSentence({
    sentence: "雨が降っているらしい",
  }, {
    lookup: async () => [{
      id: "gp-1",
      slug: "rashii",
      title: "らしい (vetted title)",
      jlpt: "N4",
      renshuuGrammarId: "123",
    }],
  });
  assert.equal(result.matches.length, 1);
  const [reading] = result.matches[0].readings;
  assert.equal(reading.grammarPointId, "gp-1");
  assert.equal(reading.title, "らしい (vetted title)");
  assert.equal(reading.jlpt, "N4");
  assert.equal(reading.renshuuGrammarId, "123");
  assert.ok(reading.evidence.some(e => e.feature === "rashii"));
  assert.deepEqual(
    result.unrecognized.map(u => u.ruleSlug),
    ["te-iru"],
  );
});

test("nested points link to their parent match", async () => {
  const result = await analyzeSentence({
    sentence: "来年日本に行こうと思う",
  }, {
    lookup: allVetted,
  });
  const outer = result.matches.findIndex(m => m.readings[0].slug === "you-to-omou");
  const inner = result.matches.find(m => m.readings[0].slug === "volitional");
  assert.ok(outer >= 0 && inner);
  assert.equal(inner.parentMatchIndex, outer);
});

test("spans and offsets index into the normalized sentence", async () => {
  const result = await analyzeSentence({
    sentence: "  日本に行きたいです ",
  }, {
    lookup: allVetted,
  });
  assert.equal(result.sentence, "日本に行きたいです");
  const [match] = result.matches;
  assert.equal(match.span.text, result.sentence.slice(match.span.start, match.span.end));
  assert.equal(match.span.text, "行きたい");
  for (const t of result.tokens) assert.equal(result.sentence.slice(t.start, t.end), t.surface);
});

test("grammatical spans with no rule are reported as no-rule", async () => {
  // 〜させる (causative) has no phase-1 rule.
  const result = await analyzeSentence({
    sentence: "子供に野菜を食べさせる",
  }, {
    lookup: allVetted,
  });
  assert.ok(result.unrecognized.some(u => u.reason === "no-rule" && u.ruleSlug === null));
});

test("a tokenizer failure surfaces as TokenizerUnavailable", async () => {
  await assert.rejects(
    analyzeSentence({
      sentence: "テスト",
    }, {
      tokenizeFn: async () => {
        throw new Error("dictionary missing");
      },
    }),
    TokenizerUnavailable,
  );
});

describe("dsl", () => {
  const tok = (surface: string, extra: Partial<AnalyzedToken> = {}): AnalyzedToken => ({
    surface,
    lemma: surface,
    reading: null,
    pos: "noun",
    posDetail: null,
    conjType: null,
    conjForm: "none",
    start: 0,
    end: 0,
    ...extra,
  });

  it("optional tokens are skipped when absent", () => {
    const rule: GrammarRule = {
      slug: "a-b-c",
      title: "",
      patterns: [[{
        surface: "a",
      }, {
        surface: "b",
        optional: true,
      }, {
        surface: "c",
      }]],
    };
    const hits = findHits([tok("a"), tok("c")], [rule]);
    assert.equal(hits.length, 1);
    assert.deepEqual([hits[0].start, hits[0].end], [0, 2]);
  });

  it("partial overlaps keep the longer hit; nested hits are both kept", () => {
    const long: GrammarRule = {
      slug: "long",
      title: "",
      patterns: [[{
        surface: "a",
      }, {
        surface: "b",
      }, {
        surface: "c",
      }]],
    };
    const inner: GrammarRule = {
      slug: "inner",
      title: "",
      patterns: [[{
        surface: "b",
      }]],
    };
    const partial: GrammarRule = {
      slug: "partial",
      title: "",
      patterns: [[{
        surface: "c",
      }, {
        surface: "d",
      }]],
    };
    const kept = resolveOverlaps(findHits([tok("a"), tok("b"), tok("c"), tok("d")], [long, inner, partial]));
    assert.deepEqual(kept.map(h => h.rule.slug), ["long", "inner"]);
  });

  it("maps IPADIC conjugation forms", () => {
    assert.equal(mapConjForm("連用タ接続"), "continuative");
    assert.equal(mapConjForm("未然ウ接続"), "irrealis");
    assert.equal(mapConjForm("仮定縮約２"), "contracted");
    assert.equal(mapConjForm("*"), "none");
  });

  it("normalizes full-width ASCII", () => {
    assert.equal(normalizeText("ＡＢＣ１２３"), "ABC123");
  });
});

test("tokenize returns contiguous offsets", async () => {
  const tokens = await tokenize("食べてしまった");
  assert.equal(tokens.at(0)?.start, 0);
  assert.equal(tokens.at(-1)?.end, "食べてしまった".length);
});

describe("routes", () => {
  it("GET rejects a missing sentence", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: "/api/grammar/analyze-sentence",
    });
    assert.equal(res.statusCode, 400);
    await app.close();
  });

  it("POST rejects a whitespace-only sentence", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/grammar/analyze-sentence",
      payload: {
        sentence: "   ",
      },
    });
    assert.equal(res.statusCode, 400);
    await app.close();
  });

  it("GET analyzes a sentence (no vetted points yet, so everything is unrecognized)", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: `/api/grammar/analyze-sentence?sentence=${encodeURIComponent("日本に行きたいです")}`,
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.deepEqual(body.matches, []);
    assert.ok(body.unrecognized.some((u: { ruleSlug: string | null }) => u.ruleSlug === "tai"));
    await app.close();
  });
});
