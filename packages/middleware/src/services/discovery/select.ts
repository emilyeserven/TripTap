/**
 * The pure half of i+1 discovery: given one candidate's analysis and the learner's mastery profile,
 * decide what in it is new, whether it passes, and how well it ranks; then fill the per-source quotas.
 * No I/O here, so every rule is unit-tested directly.
 */

import type {
  AnalyzedToken,
  AnalyzeSentenceResult,
  DiscoveryQuota,
  DiscoverySentence,
  DiscoveryShortfall,
  DiscoverySource,
  GrammarReading,
  NewPart,
  SentenceRef,
  SimpleMode,
} from "@sentence-bank/types";

import { isOverlySimple, KNOWN_THRESHOLD } from "@sentence-bank/types";

/** What TripTap knows about one word, keyed by dictionary form. */
export interface VocabMastery {
  mastery: number;
  /** Ejected from the queue or blocklisted: never counted as new, never a +1. */
  ignored?: boolean;
  /** In TripTap's vocab queue. */
  inQueue?: boolean;
  /** Studied in Renshuu (synced schedules, or the queue says it went across). */
  inRenshuu?: boolean;
  /** Set by a `profileOverride`: the value is used as given, even for a core word. */
  overridden?: boolean;
  reading?: string | null;
  meaning?: string | null;
}

export interface MasteryProfile {
  vocab: Map<string, VocabMastery>;
  /** Grammar point id → mastery. A vetted point with no entry counts as known (see below). */
  grammar: Map<string, number>;
}

/**
 * A settled grammar point the learner isn't actively working on counts as known: it is in their own
 * vetted list. Points in a current goal come in lower (see `profile.ts`), so they surface as new parts.
 */
export const DEFAULT_VETTED_GRAMMAR_MASTERY = 0.8;

export type DiscoveryTarget =
  | { kind: "vocab"; lemma: string; label: string }
  | { kind: "grammar"; grammarPointId: string; label: string };

/** A sentence from one of the pools, before analysis. */
export interface Candidate {
  source: DiscoverySource;
  ref: SentenceRef;
  text: string;
  reading: DiscoverySentence["reading"];
  translation: string | null;
  license: string | null;
}

const CONTENT_POS = new Set(["noun", "verb", "adjective", "adjectival-noun", "adverb"]);
/** Detail tags that are never vocabulary to learn: dependent forms, suffixes, numbers, names, pronouns. */
const NON_VOCAB_DETAIL = new Set(["非自立", "接尾", "数", "固有名詞", "代名詞"]);
const JAPANESE_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/**
 * Words so basic that a sentence should never be rejected for them, whatever the profile says. A floor,
 * not a frequency list: TripTap has no word-frequency data yet.
 */
const CORE_LEMMAS = new Set([
  "する",
  "ある",
  "いる",
  "なる",
  "できる",
  "言う",
  "いう",
  "行く",
  "いく",
  "来る",
  "くる",
  "見る",
  "思う",
  "分かる",
  "わかる",
  "知る",
  "持つ",
  "出る",
  "入る",
  "使う",
  "食べる",
  "飲む",
  "聞く",
  "話す",
  "読む",
  "書く",
  "買う",
  "待つ",
  "作る",
  "会う",
  "人",
  "日",
  "年",
  "時",
  "今",
  "中",
  "前",
  "後",
  "上",
  "下",
  "方",
  "物",
  "事",
  "所",
  "何",
  "なに",
  "なん",
  "本",
  "日本",
  "日本語",
  "私",
  "僕",
  "今日",
  "明日",
  "昨日",
  "毎日",
  "家",
  "友達",
  "先生",
  "学校",
  "仕事",
  "時間",
  "お金",
  "いい",
  "良い",
  "よい",
  "ない",
  "多い",
  "大きい",
  "小さい",
  "新しい",
  "古い",
  "高い",
  "安い",
  "好き",
  "大丈夫",
  "本当",
  "もう",
  "まだ",
  "また",
  "よく",
  "とても",
  "少し",
  "ちょっと",
  "全部",
  "一緒",
  "そう",
  "こう",
  "どう",
  "ここ",
  "そこ",
]);

/** True when the token is a word a learner could not know (as opposed to grammar or a name). */
export function isContentToken(token: AnalyzedToken): boolean {
  if (!CONTENT_POS.has(token.pos)) return false;
  if (token.posDetail && NON_VOCAB_DETAIL.has(token.posDetail)) return false;
  return JAPANESE_RE.test(token.surface);
}

/** The dictionary form to key a token by (kuromoji gives `*` for unknown words). */
export function lemmaOf(token: AnalyzedToken): string {
  return token.lemma && token.lemma !== "*" ? token.lemma : token.surface;
}

export function toHiragana(katakana: string): string {
  return katakana.replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

/** A word's mastery: core words are known, ignored words are skipped (`null`), unseen words are 0. */
export function vocabMastery(lemma: string, profile: MasteryProfile): VocabMastery | null {
  const entry = profile.vocab.get(lemma);
  if (entry?.ignored) return null;
  if (entry?.overridden) return entry;
  if (CORE_LEMMAS.has(lemma))
    return {
      ...entry,
      mastery: Math.max(1, entry?.mastery ?? 0),
    };
  return (
    entry ?? {
      mastery: 0,
    }
  );
}

function statusOf(mastery: number): NewPart["status"] {
  return mastery >= KNOWN_THRESHOLD ? "known" : "new";
}

function vocabLabel(
  lemma: string,
  token: AnalyzedToken | null,
  entry: VocabMastery | null,
): string {
  // A reading only helps when the word has kanji (ケーキ（けーき） is noise).
  const reading = !/\p{Script=Han}/u.test(lemma)
    ? null
    : (entry?.reading ??
      (token && token.surface === lemma && token.reading ? toHiragana(token.reading) : null));
  const head = reading && reading !== lemma ? `${lemma}（${reading}）` : lemma;
  return entry?.meaning ? `${head}: ${entry.meaning}` : head;
}

function spanOfTokens(
  text: string,
  tokens: AnalyzedToken[],
  from: number,
  to: number,
): NewPart["span"] {
  const start = tokens[from].start;
  const end = tokens[to - 1].end;
  return {
    start,
    end,
    text: text.slice(start, end),
  };
}

/** Where the target sits in the sentence, and which token indexes it covers; null when it isn't there. */
function locateTarget(
  analysis: AnalyzeSentenceResult,
  target: DiscoveryTarget,
): { span: NewPart["span"]; covered: Set<number> } | null {
  const { sentence, tokens, matches } = analysis;
  if (target.kind === "grammar") {
    const match = matches.find(m =>
      m.readings.some(r => r.grammarPointId === target.grammarPointId),
    );
    if (!match) return null;
    // The grammar's own tokens stay countable: in 忘れてしまう, 忘れる is still a word to know.
    return {
      span: match.span,
      covered: new Set(),
    };
  }
  const index = tokens.findIndex(t => lemmaOf(t) === target.lemma || t.surface === target.lemma);
  if (index >= 0)
    return {
      span: spanOfTokens(sentence, tokens, index, index + 1),
      covered: new Set([index]),
    };
  const at = sentence.indexOf(target.lemma);
  if (at < 0) return null;
  const end = at + target.lemma.length;
  const covered = new Set<number>();
  tokens.forEach((t, i) => {
    if (t.start < end && t.end > at) covered.add(i);
  });
  return {
    span: {
      start: at,
      end,
      text: target.lemma,
    },
    covered,
  };
}

export interface Assessment {
  newParts: NewPart[];
  plusN: number;
  coverage: number;
  /** Too little sentence around the target to learn from (`isOverlySimple`). */
  simple: boolean;
}

/**
 * What is new in a sentence for this learner, target first. Null when the target isn't in it. Each
 * unknown word or not-yet-known goal grammar point is one extra part; words are counted once per lemma.
 */
export function assessCandidate(
  analysis: AnalyzeSentenceResult,
  target: DiscoveryTarget,
  profile: MasteryProfile,
  /** Grammar too basic to count as context for `simple` (the `simpleGrammar` baseline). */
  isBaseline: (reading: GrammarReading) => boolean = () => false,
): Assessment | null {
  const located = locateTarget(analysis, target);
  if (!located) return null;
  const { sentence, tokens, matches } = analysis;

  let targetMastery: number;
  let targetInQueue = false;
  let targetLabel = target.label;
  if (target.kind === "vocab") {
    const entry = vocabMastery(target.lemma, profile);
    targetMastery = entry?.mastery ?? 0;
    targetInQueue = entry?.inQueue ?? false;
    const token = located.covered.size === 1 ? tokens[[...located.covered][0]] : null;
    targetLabel = vocabLabel(target.lemma, token, entry);
  } else {
    const recorded = profile.grammar.get(target.grammarPointId);
    targetMastery = recorded ?? DEFAULT_VETTED_GRAMMAR_MASTERY;
  }
  const targetPart: NewPart = {
    span: located.span,
    unit:
      target.kind === "vocab"
        ? {
            kind: "vocab",
            lemma: target.lemma,
          }
        : {
            kind: "grammar",
            grammarPointId: target.grammarPointId,
          },
    role: "target",
    status: statusOf(targetMastery),
    mastery: targetMastery,
    label: targetLabel,
    inQueue: targetInQueue,
  };

  const extras: NewPart[] = [];
  const seenLemmas = new Set<string>();
  // A word target is one of the sentence's words (and not yet known, for coverage); grammar isn't a word.
  let counted = target.kind === "vocab" ? 1 : 0;
  let known = 0;
  tokens.forEach((token, i) => {
    if (located.covered.has(i) || !isContentToken(token)) return;
    const lemma = lemmaOf(token);
    if (lemma === (target.kind === "vocab" ? target.lemma : null) || seenLemmas.has(lemma)) return;
    // Every other word is context, known, unknown or ignored alike.
    seenLemmas.add(lemma);
    const entry = vocabMastery(lemma, profile);
    if (!entry) return;
    counted++;
    if (entry.mastery >= KNOWN_THRESHOLD) {
      known++;
      return;
    }
    extras.push({
      span: spanOfTokens(sentence, tokens, i, i + 1),
      unit: {
        kind: "vocab",
        lemma,
      },
      role: "extra",
      status: statusOf(entry.mastery),
      mastery: entry.mastery,
      label: vocabLabel(lemma, token, entry),
      inQueue: entry.inQueue ?? false,
    });
  });

  const seenPoints = new Set<string>();
  const contextPoints = new Set<string>();
  for (const match of matches) {
    const top = match.readings[0];
    if (!top || seenPoints.has(top.grammarPointId)) continue;
    if (
      target.kind === "grammar" &&
      match.readings.some(r => r.grammarPointId === target.grammarPointId)
    )
      continue;
    seenPoints.add(top.grammarPointId);
    if (!isBaseline(top)) contextPoints.add(top.grammarPointId);
    const mastery = profile.grammar.get(top.grammarPointId) ?? DEFAULT_VETTED_GRAMMAR_MASTERY;
    if (mastery >= KNOWN_THRESHOLD) continue;
    extras.push({
      span: match.span,
      unit: {
        kind: "grammar",
        grammarPointId: top.grammarPointId,
      },
      role: "extra",
      status: statusOf(mastery),
      mastery,
      label: top.title,
      inQueue: false,
    });
  }

  extras.sort((a, b) => a.span.start - b.span.start);
  const newParts = [targetPart, ...extras];
  return {
    newParts,
    plusN: newParts.length,
    coverage: counted === 0 ? 1 : round(known / counted),
    simple: isOverlySimple({
      text: sentence,
      contextWords: seenLemmas.size,
      otherGrammar: contextPoints.size,
    }),
  };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** 1 inside the comfortable 8–25 character band, falling off either side. */
export function lengthFit(length: number): number {
  if (length < 8) return length / 8;
  if (length <= 25) return 1;
  return Math.max(0, 1 - (length - 25) / 40);
}

/**
 * Ranking score: mostly coverage (more of the sentence already known reads easier; Nation treats ~98%
 * coverage as the comfort line), then length, with a bonus for a true i+1 so it sorts ahead of an i+2.
 */
export function scoreCandidate(assessment: Assessment, text: string): number {
  return round(
    0.5 * assessment.coverage + 0.3 * lengthFit(text.length) + (assessment.plusN === 1 ? 0.2 : 0),
  );
}

const byScore = (a: DiscoverySentence, b: DiscoverySentence) =>
  b.score - a.score || a.plusN - b.plusN || a.text.localeCompare(b.text);

const SIMPLE_LIMIT: Record<SimpleMode, number> = {
  "include": Infinity,
  "limit-one": 1,
  "exclude": 0,
};

/**
 * Take the best `quota[source]` sentences from each source, then fill any gap from the AI-lesson
 * fallback pool. A quota that can't be met is reported, never met by relaxing `maxUnknown`.
 *
 * `simple` caps overly simple sentences across the whole response: with `limit-one` the first one
 * reached is kept (sources in quota order, each best first, the fallback last) and later ones are
 * passed over for the next sentence in line. `simpleSkipped` counts the ones passed over.
 */
export function fillQuotas(
  passing: Map<DiscoverySource, DiscoverySentence[]>,
  quota: DiscoveryQuota,
  failures = new Map<DiscoverySource, DiscoveryShortfall["reason"]>(),
  simple: SimpleMode = "include",
): { sentences: DiscoverySentence[]; shortfall: DiscoveryShortfall[]; simpleSkipped: number } {
  let simpleLeft = SIMPLE_LIMIT[simple];
  let simpleSkipped = 0;
  const take = (pool: DiscoverySentence[], wanted: number): DiscoverySentence[] => {
    const taken: DiscoverySentence[] = [];
    for (const sentence of [...pool].sort(byScore)) {
      if (taken.length >= wanted) break;
      if (sentence.simple) {
        if (simpleLeft <= 0) {
          simpleSkipped++;
          continue;
        }
        simpleLeft--;
      }
      taken.push(sentence);
    }
    return taken;
  };

  const chosen: DiscoverySentence[] = [];
  const shortfall: DiscoveryShortfall[] = [];
  for (const [source, wanted] of Object.entries(quota) as [DiscoverySource, number][]) {
    const taken = take(passing.get(source) ?? [], wanted);
    chosen.push(...taken);
    if (taken.length < wanted) {
      shortfall.push({
        source,
        wanted,
        got: taken.length,
        reason: failures.get(source) ?? "not-enough-matches",
      });
    }
  }
  const missing = shortfall.reduce((n, s) => n + s.wanted - s.got, 0);
  const fallback = take(passing.get("ai-lesson") ?? [], missing);
  return {
    sentences: [
      ...chosen.sort(byScore),
      ...fallback.map(s => ({
        ...s,
        fallback: true,
      })),
    ],
    shortfall,
    simpleSkipped,
  };
}
