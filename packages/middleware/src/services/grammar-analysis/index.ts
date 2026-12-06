import type {
  AnalyzedToken,
  AnalyzeSentenceInput,
  AnalyzeSentenceResult,
  GrammarMatch,
  TextSpan,
  UnrecognizedSpan,
} from "@sentence-bank/types";
import { createHash } from "node:crypto";

import { findHits, resolveOverlaps, type GrammarRule, type RuleHit } from "@/services/grammar-analysis/dsl";
import {
  defaultVettedGrammarLookup,
  type VettedGrammarLookup,
  type VettedGrammarPoint,
} from "@/services/grammar-analysis/lookup";
import { RULES } from "@/services/grammar-analysis/rules";
import { normalizeText, tokenize, TOKENIZER_NAME } from "@/services/nlp/tokenize";

/**
 * Deterministic grammar analysis: normalize → tokenize → match rules → link to vetted points.
 *
 * Same input, same output, and no grammar point id that isn't vetted. Phase 1 rules are unambiguous,
 * so each match carries one reading at confidence 1; the phase-2 sense scorer will add competing
 * readings (は topic vs contrast, 〜られる passive vs potential…) with evidence-weighted confidences.
 */

/** The tokenizer could not load its dictionary; the route maps this to 503. */
export class TokenizerUnavailable extends Error {
  constructor(cause: unknown) {
    super(`Tokenizer unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "TokenizerUnavailable";
  }
}

export interface AnalyzeDeps {
  lookup?: VettedGrammarLookup;
  tokenizeFn?: (text: string) => Promise<AnalyzedToken[]>;
  rules?: GrammarRule[];
}

const DEFAULT_MIN_CONFIDENCE = 0.15;

/**
 * Auxiliaries so basic they'd flood `unrecognized` (past, copula, polite, plain negative, volitional).
 * They are still visible in `tokens`.
 */
const BASIC_AUXILIARIES = new Set(["た", "だ", "です", "ない", "ぬ", "ん", "う"]);

function rulesFingerprint(rules: GrammarRule[]): string {
  return JSON.stringify(rules, (_key, value: unknown) =>
    value instanceof RegExp ? `/${value.source}/${value.flags}` : value);
}

const DEFAULT_RULES_FINGERPRINT = rulesFingerprint(RULES);

function rulesVersion(rules: GrammarRule[], vetted: VettedGrammarPoint[]): string {
  const fingerprint = rules === RULES ? DEFAULT_RULES_FINGERPRINT : rulesFingerprint(rules);
  // Everything a reading copies from the point, so an edited title or JLPT level isn't served stale.
  const points = vetted.map(p => JSON.stringify([p.slug, p.id, p.title, p.jlpt ?? null, p.renshuuGrammarId ?? null]))
    .sort()
    .join(",");
  return createHash("sha1").update(fingerprint).update("|").update(points).digest("hex").slice(0, 12);
}

function spanOf(sentence: string, tokens: AnalyzedToken[], start: number, end: number): TextSpan {
  const from = tokens.at(start)?.start ?? 0;
  const to = tokens.at(end - 1)?.end ?? from;
  return {
    start: from,
    end: to,
    text: sentence.slice(from, to),
  };
}

/** A token that carries grammar on its own (helper/suffix verbs, auxiliaries, conjunctive particles). */
function looksGrammatical(token: AnalyzedToken): boolean {
  if (token.pos === "auxiliary") return !BASIC_AUXILIARIES.has(token.lemma);
  if (token.pos === "verb") return token.posDetail === "非自立" || token.posDetail === "接尾";
  if (token.pos === "particle") {
    return token.posDetail === "接続助詞" && token.surface !== "て" && token.surface !== "で";
  }
  return false;
}

/** Runs of grammatical-looking tokens that no rule (vetted or not) covered. */
function uncoveredSpans(sentence: string, tokens: AnalyzedToken[], hits: RuleHit[]): UnrecognizedSpan[] {
  const covered = new Set<number>();
  for (const hit of hits) {
    for (let i = hit.start; i < hit.end; i += 1) covered.add(i);
  }
  const spans: UnrecognizedSpan[] = [];
  let runStart = -1;
  const close = (end: number) => {
    if (runStart < 0) return;
    spans.push({
      span: spanOf(sentence, tokens, runStart, end),
      tokenRange: [runStart, end],
      ruleSlug: null,
      reason: "no-rule",
    });
    runStart = -1;
  };
  tokens.forEach((token, i) => {
    if (!covered.has(i) && looksGrammatical(token)) {
      if (runStart < 0) runStart = i;
    }
    else {
      close(i);
    }
  });
  close(tokens.length);
  return spans;
}

function toMatch(
  sentence: string,
  tokens: AnalyzedToken[],
  hit: RuleHit,
  point: VettedGrammarPoint,
): GrammarMatch {
  return {
    span: spanOf(sentence, tokens, hit.start, hit.end),
    tokenRange: [hit.start, hit.end],
    readings: [{
      grammarPointId: point.id,
      slug: hit.rule.slug,
      title: point.title,
      confidence: 1,
      evidence: hit.evidence.map(e => ({
        feature: e.feature,
        weight: 1,
        tokens: e.tokens,
      })),
      jlpt: point.jlpt ?? null,
      renshuuGrammarId: point.renshuuGrammarId ?? null,
    }],
    ambiguous: false,
  };
}

/** Point each match at the smallest earlier match that contains it. Input is sorted parent-first. */
function linkParents(matches: GrammarMatch[]): void {
  matches.forEach((match, i) => {
    let best = -1;
    for (let j = 0; j < i; j += 1) {
      const outer = matches.at(j);
      if (!outer) continue;
      const [os, oe] = outer.tokenRange;
      const [is, ie] = match.tokenRange;
      if (os <= is && ie <= oe && (oe - os) > (ie - is)) {
        const current = best >= 0 ? matches.at(best) : undefined;
        if (!current || (oe - os) <= (current.tokenRange[1] - current.tokenRange[0])) best = j;
      }
    }
    if (best >= 0) match.parentMatchIndex = best;
  });
}

const CACHE_LIMIT = 500;
const cache = new Map<string, AnalyzeSentenceResult>();

function remember(key: string, result: AnalyzeSentenceResult): void {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, result);
}

/** Analyze one sentence. Throws {@link TokenizerUnavailable} if the dictionary can't load. */
export async function analyzeSentence(
  input: AnalyzeSentenceInput,
  deps: AnalyzeDeps = {},
): Promise<AnalyzeSentenceResult> {
  const lookup = deps.lookup ?? defaultVettedGrammarLookup;
  const tokenizeFn = deps.tokenizeFn ?? tokenize;
  const rules = deps.rules ?? RULES;
  const minConfidence = input.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  const sentence = normalizeText(input.sentence);

  const vetted = await lookup();
  const version = rulesVersion(rules, vetted);
  // Only the default tokenizer is cached; injected ones (tests) always run.
  const cacheKey = deps.tokenizeFn
    ? null
    : JSON.stringify([version, sentence, input.context ?? "", minConfidence]);
  const cached = cacheKey ? cache.get(cacheKey) : undefined;
  if (cached) return cached;

  let tokens: AnalyzedToken[];
  try {
    tokens = await tokenizeFn(sentence);
  }
  catch (err) {
    throw new TokenizerUnavailable(err);
  }

  const bySlug = new Map(vetted.map(p => [p.slug, p]));
  const hits = resolveOverlaps(findHits(tokens, rules));

  const matches: GrammarMatch[] = [];
  const unrecognized: UnrecognizedSpan[] = [];
  for (const hit of hits) {
    const point = bySlug.get(hit.rule.slug);
    if (point) {
      const match = toMatch(sentence, tokens, hit, point);
      match.readings = match.readings.filter(r => r.confidence >= minConfidence);
      if (match.readings.length > 0) matches.push(match);
    }
    else {
      unrecognized.push({
        span: spanOf(sentence, tokens, hit.start, hit.end),
        tokenRange: [hit.start, hit.end],
        ruleSlug: hit.rule.slug,
        reason: "point-not-vetted",
      });
    }
  }
  linkParents(matches);
  unrecognized.push(...uncoveredSpans(sentence, tokens, hits));
  unrecognized.sort((a, b) => a.tokenRange[0] - b.tokenRange[0]);

  const result: AnalyzeSentenceResult = {
    sentence,
    tokens,
    matches,
    unrecognized,
    engine: {
      tokenizer: TOKENIZER_NAME,
      rulesVersion: version,
    },
  };
  if (cacheKey) remember(cacheKey, result);
  return result;
}

/**
 * Which rules fire in a sentence, ignoring the vetting gate — for internal tooling only (proposing
 * which rule a grammar point should link to). Never expose this as grammar point output.
 */
export async function ruleSlugsIn(
  sentence: string,
  tokenizeFn: (text: string) => Promise<AnalyzedToken[]> = tokenize,
): Promise<Set<string>> {
  const tokens = await tokenizeFn(normalizeText(sentence));
  return new Set(findHits(tokens, RULES).map(h => h.rule.slug));
}
