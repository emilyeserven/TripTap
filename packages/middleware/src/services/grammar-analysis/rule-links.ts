import type { GrammarRule } from "@/services/grammar-analysis/dsl";
import type {
  GrammarPoint,
  GrammarRuleSummary,
  RuleLinkCandidate,
  RuleLinkSuggestion,
} from "@sentence-bank/types";

import { and, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { sentences } from "@/db/schema";
import { ruleSlugsIn } from "@/services/grammar-analysis";
import { RULES } from "@/services/grammar-analysis/rules";
import { listGrammarPoints } from "@/services/grammar-points";

/**
 * Proposing which analyzer rule each settled grammar point should link to (`rule_slug`).
 *
 * Nothing here writes: the learner reviews the proposals and applies the ones they accept through
 * `PATCH /api/grammar-points/:id`. Two kinds of evidence, both deterministic:
 *
 *  1. **Title** — the point's title, construction patterns or tag name spell the rule's pattern
 *     (`〜てしまう` ↔ `te-shimau`'s `てしまう`).
 *  2. **Examples** — the rule fires in the point's own example sentences (AI-lesson examples, plus
 *     bank sentences tagged with the point's Grammar Source tag).
 */

/** Rules so common that "fires in the examples" says nothing about the point. */
const GENERIC_SLUGS = new Set(["masu", "te-iru"]);

const MIN_SCORE = 1.5;
const MAX_EXAMPLES = 8;

/** Strip the decoration that varies between spellings of one pattern. */
export function normalizePattern(text: string): string {
  return (
    text
      .normalize("NFKC")
      .replace(/[(（][^)）]*[)）]/g, "")
      // NFKC has already turned … into "...", so the dots are stripped one by one.
      .replace(/[〜~～・\s「」『』….+＋\-－/]/g, "")
      // Slot letters in learner notation: Vたい, Nのために, Aすぎる.
      .replace(/[A-Za-z]/g, "")
      .trim()
  );
}

/**
 * The Japanese pattern(s) a rule title spells: `〜たら (if / when)` → [`たら`]. A two-part pattern
 * (`〜たり〜たりする`) also yields its first part, which is how learners often title it.
 */
export function ruleCores(rule: Pick<GrammarRule, "title">): string[] {
  const japanese = rule.title.split(" (")[0];
  const cores = japanese.split("/").flatMap(part => {
    const segments = part
      .split(/[〜~～]/)
      .map(normalizePattern)
      .filter(seg => seg.length > 0);
    const whole = normalizePattern(part);
    const first = segments.at(0) ?? "";
    return segments.length > 1 && first.length >= 2 ? [whole, first] : [whole];
  });
  return [...new Set(cores.filter(core => core.length > 0))];
}

/** Shorter cores (う, よう, ば) are too common inside other patterns to count as "contains". */
const MIN_CONTAINED_CORE = 3;

interface PointText {
  title: string;
  tagName: string | null;
  constructionPatterns: string[];
}

function titleEvidence(
  point: PointText,
  rule: GrammarRule,
): { score: number; reason: string | null } {
  const texts = [point.title, point.tagName ?? "", ...point.constructionPatterns]
    .map(normalizePattern)
    .filter(t => t.length > 0);
  let best = 0;
  let reason: string | null = null;
  for (const core of ruleCores(rule)) {
    for (const text of texts) {
      let score = 0;
      if (text === core) score = 3;
      else if (core.length >= MIN_CONTAINED_CORE && text.includes(core)) score = 2;
      else if (text.length >= MIN_CONTAINED_CORE && core.includes(text)) score = 1;
      if (score > best) {
        best = score;
        reason = score === 3 ? `title matches "${core}"` : `title contains "${core}"`;
      }
    }
  }
  return {
    score: best,
    reason,
  };
}

/**
 * Score every rule for one point. Pure: `exampleHits` holds, per example sentence, the rule slugs that
 * fired in it. A rule is proposed only on title evidence, or on example evidence strong enough that
 * the rule isn't just everywhere.
 */
export function scoreRules(
  point: PointText,
  exampleHits: Set<string>[],
  rules: GrammarRule[] = RULES,
): Omit<RuleLinkCandidate, "alsoLinkedTo">[] {
  const candidates: Omit<RuleLinkCandidate, "alsoLinkedTo">[] = [];
  for (const rule of rules) {
    const title = titleEvidence(point, rule);
    const fired = exampleHits.filter(h => h.has(rule.slug)).length;
    const ratio = exampleHits.length > 0 ? fired / exampleHits.length : 0;
    const examples = GENERIC_SLUGS.has(rule.slug) && title.score === 0 ? 0 : 2 * ratio;
    const score = title.score + examples;
    if (score < MIN_SCORE) continue;
    if (title.score === 0 && ratio < 0.75) continue;
    const reasons = [
      ...(title.reason ? [title.reason] : []),
      ...(fired > 0 ? [`fires in ${fired} of ${exampleHits.length} example sentences`] : []),
    ];
    candidates.push({
      slug: rule.slug,
      title: rule.title,
      score: Math.round(score * 100) / 100,
      reasons,
    });
  }
  return candidates.sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug));
}

/** Example sentences for a point: its own examples, then bank sentences tagged with its tag. */
async function examplesFor(point: GrammarPoint): Promise<string[]> {
  const own = [...point.examples, ...point.easyExamples].map(e => e.jp);
  if (own.length >= MAX_EXAMPLES || !point.tagId) return own.slice(0, MAX_EXAMPLES);
  const tagged = await db
    .select({
      text: sentences.text,
    })
    .from(sentences)
    .where(
      and(
        eq(sentences.kind, "bank"),
        sql`${sentences.terms} @> ${JSON.stringify([
          {
            id: point.tagId,
          },
        ])}::jsonb`,
      ),
    )
    .limit(MAX_EXAMPLES - own.length);
  return [...own, ...tagged.map(r => r.text)];
}

/** Every rule, with the settled points linked to it. */
export async function listRules(): Promise<GrammarRuleSummary[]> {
  const settled = await listGrammarPoints("settled");
  return RULES.map(rule => ({
    slug: rule.slug,
    title: rule.title,
    linkedPointIds: settled.filter(p => p.ruleSlug === rule.slug).map(p => p.id),
  }));
}

/** A proposal for every settled grammar point. */
export async function suggestRuleLinks(): Promise<RuleLinkSuggestion[]> {
  const settled = await listGrammarPoints("settled");
  const linkedTitles = new Map<string, { id: string; title: string }[]>();
  for (const p of settled) {
    if (!p.ruleSlug) continue;
    linkedTitles.set(p.ruleSlug, [
      ...(linkedTitles.get(p.ruleSlug) ?? []),
      {
        id: p.id,
        title: p.title,
      },
    ]);
  }

  const out: RuleLinkSuggestion[] = [];
  for (const point of settled) {
    const examples = await examplesFor(point);
    const exampleHits = await Promise.all(examples.map(s => ruleSlugsIn(s)));
    const candidates = scoreRules(
      {
        title: point.title,
        tagName: point.tagName,
        constructionPatterns: point.constructions.map(c => c.pattern),
      },
      exampleHits,
    ).map(c => ({
      ...c,
      alsoLinkedTo: (linkedTitles.get(c.slug) ?? [])
        .filter(l => l.id !== point.id)
        .map(l => l.title),
    }));
    out.push({
      pointId: point.id,
      title: point.title,
      nuance: point.nuance,
      currentSlug: point.ruleSlug,
      suggestion: candidates.at(0) ?? null,
      alternatives: candidates.slice(1, 4),
      examplesChecked: examples.length,
    });
  }
  return out;
}
