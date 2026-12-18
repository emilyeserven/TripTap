import type { AnalyzedPos, AnalyzedToken, ConjForm } from "@sentence-bank/types";

/**
 * A tiny token-pattern language for grammar rules, in the spirit of spaCy's rule-based Matcher.
 *
 * Rules match the normalized token stream from `services/nlp/tokenize.ts`, never the raw string:
 * like CSS selectors run against a parsed DOM rather than regexes run against HTML.
 */

/** One token constraint. Every field that is set must hold. */
export interface TokenTest {
  surface?: string | RegExp;
  lemma?: string | RegExp;
  pos?: AnalyzedPos | AnalyzedPos[];
  /** The tokenizer's raw detail tag, e.g. `非自立` or `接続助詞`. */
  posDetail?: string | RegExp;
  form?: ConjForm | ConjForm[];
  /** The token may be absent. */
  optional?: boolean;
  /** Names the clue this token provides, reported as evidence. */
  feature?: string;
  /**
   * Makes this test a gap instead of a token: it skips 0 to `max` tokens of any kind, nearest first,
   * so the pattern's next test finds the closest token that passes it. A gap never skips a token that
   * passes one of `stopAt`, which keeps a two-part point (なかなか〜ない) inside one clause. Every
   * other field is ignored on a gap test, and a gap is never reported as evidence.
   */
  gap?: {
    max: number;
    stopAt?: TokenTest[];
  };
}

export interface GrammarRule {
  /** Stable key a `grammar_points` row is linked to. Never rename once a point references it. */
  slug: string;
  /** Human label, used only in tests and logs; readings take their title from the grammar point. */
  title: string;
  /** Alternative token sequences that each prove the point (e.g. full and contracted forms). */
  patterns: TokenTest[][];
  /** Rejects a match when the token right after it passes this test. */
  notFollowedBy?: TokenTest;
  /** Rejects a match when the token right before it passes this test. */
  notPrecededBy?: TokenTest;
  /**
   * What i+1 discovery searches example pools for when a point linked to this rule is the target.
   * Defaults to the first core of the title (`ruleCores`), which for a two-part title is both parts
   * run together (たりたりする), a string no sentence contains.
   */
  search?: string;
}

/** A raw hit: which rule, which tokens, and the clues read from them. */
export interface RuleHit {
  rule: GrammarRule;
  /** Inclusive start, exclusive end. */
  start: number;
  end: number;
  evidence: { feature: string; tokens: number[] }[];
}

function matchesValue(value: string | null, test: string | RegExp | undefined): boolean {
  if (test === undefined) return true;
  if (value === null) return false;
  return typeof test === "string" ? value === test : test.test(value);
}

function matchesOneOf<T>(value: T, test: T | T[] | undefined): boolean {
  if (test === undefined) return true;
  return Array.isArray(test) ? test.includes(value) : value === test;
}

export function tokenPasses(token: AnalyzedToken, test: TokenTest): boolean {
  return (
    matchesValue(token.surface, test.surface) &&
    matchesValue(token.lemma, test.lemma) &&
    matchesOneOf(token.pos, test.pos) &&
    matchesValue(token.posDetail, test.posDetail) &&
    matchesOneOf(token.conjForm, test.form)
  );
}

/**
 * Try `pattern` at token `at`. Returns the matched token index for each test (or -1 when an optional
 * test was skipped), or null. Optional tests try "present" first so the longest reading wins.
 */
function matchAt(
  tokens: AnalyzedToken[],
  pattern: TokenTest[],
  at: number,
  p = 0,
): number[] | null {
  if (p === pattern.length) return [];
  const test = pattern[p];
  if (test.gap) {
    const { max, stopAt = [] } = test.gap;
    for (let skip = 0; skip <= max; skip += 1) {
      const rest = matchAt(tokens, pattern, at + skip, p + 1);
      if (rest) return [-1, ...rest];
      const skipped = tokens.at(at + skip);
      if (!skipped || stopAt.some(stop => tokenPasses(skipped, stop))) break;
    }
    return null;
  }
  const token = tokens.at(at);
  if (token && tokenPasses(token, test)) {
    const rest = matchAt(tokens, pattern, at + 1, p + 1);
    if (rest) return [at, ...rest];
  }
  if (test.optional) {
    const rest = matchAt(tokens, pattern, at, p + 1);
    if (rest) return [-1, ...rest];
  }
  return null;
}

/** Every hit of every rule, before overlap resolution. */
export function findHits(tokens: AnalyzedToken[], rules: GrammarRule[]): RuleHit[] {
  const hits: RuleHit[] = [];
  for (const rule of rules) {
    for (let at = 0; at < tokens.length; at += 1) {
      for (const pattern of rule.patterns) {
        const positions = matchAt(tokens, pattern, at);
        const used = positions?.filter(i => i >= 0) ?? [];
        if (used.length === 0) continue;
        const start = Math.min(...used);
        const end = Math.max(...used) + 1;
        const next = tokens.at(end);
        if (rule.notFollowedBy && next && tokenPasses(next, rule.notFollowedBy)) continue;
        const prev = start > 0 ? tokens.at(start - 1) : undefined;
        if (rule.notPrecededBy && prev && tokenPasses(prev, rule.notPrecededBy)) continue;
        const evidence = pattern.flatMap((test, i) => {
          const idx = positions?.at(i) ?? -1;
          return test.feature && idx >= 0
            ? [
                {
                  feature: test.feature,
                  tokens: [idx],
                },
              ]
            : [];
        });
        hits.push({
          rule,
          start,
          end,
          evidence:
            evidence.length > 0
              ? evidence
              : [
                  {
                    feature: `${rule.slug}-pattern`,
                    tokens: used,
                  },
                ],
        });
        break; // first (longest-listed) alternative wins at this position
      }
    }
  }
  return hits;
}

const length = (h: RuleHit) => h.end - h.start;
const overlaps = (a: RuleHit, b: RuleHit) => a.start < b.end && b.start < a.end;

/**
 * Drop repeat hits of the same rule over the same tokens, keeping the longest. Different rules may
 * overlap freely: points chain through shared tokens (しまい in 食べてしまいたい is both the end of
 * 〜てしまう and the stem 〜たい attaches to), and nested ones (volitional inside 〜うと思う) are
 * linked parent-to-child later. Result is sorted by start, then longest first, so a parent always
 * precedes its children.
 */
export function resolveOverlaps(hits: RuleHit[]): RuleHit[] {
  const ranked = [...hits].sort((a, b) => length(b) - length(a) || a.start - b.start);
  const kept: RuleHit[] = [];
  for (const hit of ranked) {
    if (!kept.some(k => k.rule.slug === hit.rule.slug && overlaps(k, hit))) kept.push(hit);
  }
  return kept.sort((a, b) => a.start - b.start || length(b) - length(a));
}
