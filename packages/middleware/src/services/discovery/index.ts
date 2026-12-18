/**
 * i+1 sentence discovery (`GET /api/discovery/i-plus-one`): resolve the target, pull candidates from
 * each pool, analyze them with the grammar analyzer, keep those whose only new parts are the target
 * plus at most `maxUnknown − 1` extras, and fill the per-source quotas. The pure rules live in
 * `./select.ts`; the learner's profile in `./profile.ts`; the pools in `./sources.ts`.
 */

import type { Candidate, DiscoveryTarget, MasteryProfile } from "@/services/discovery/select";
import type { PoolFetcher } from "@/services/discovery/sources";
import type {
  AnalyzeSentenceResult,
  DiscoverySentence,
  DiscoverySet,
  DiscoveryShortfall,
  DiscoverySource,
  GrammarPoint,
  GrammarReading,
  IPlusOneQuery,
} from "@sentence-bank/types";

import {
  ANALYZE_SENTENCE_MAX_LENGTH,
  DEFAULT_DISCOVERY_QUOTA,
  DEFAULT_MAX_UNKNOWN,
  DEFAULT_SIMPLE_GRAMMAR,
  DEFAULT_SIMPLE_MODE,
  isBaselineGrammar,
  KNOWN_THRESHOLD,
  parseQuota,
  parseSimpleGrammar,
} from "@sentence-bank/types";

import {
  applyOverride,
  loadMasteryProfile,
  lookUpUnknownRenshuuWords,
  parseProfileOverride,
} from "@/services/discovery/profile";
import {
  assessCandidate,
  fillQuotas,
  isContentToken,
  lemmaOf,
  scoreCandidate,
} from "@/services/discovery/select";
import { DEFAULT_POOLS } from "@/services/discovery/sources";
import { analyzeSentence } from "@/services/grammar-analysis";
import { defaultVettedGrammarLookup } from "@/services/grammar-analysis/lookup";
import { RULE_JLPT } from "@/services/grammar-analysis/rule-levels";
import { normalizePattern, ruleCores } from "@/services/grammar-analysis/rule-links";
import { RULES } from "@/services/grammar-analysis/rules";
import { listGrammarPoints } from "@/services/grammar-points";
import { normalizeText, tokenize } from "@/services/nlp/tokenize";

/** A request that can't be served as asked; `statusCode` is what the route answers with. */
export class DiscoveryError extends Error {
  constructor(
    message: string,
    readonly statusCode: 400 | 404 | 422,
  ) {
    super(message);
  }
}

type PointRef = Pick<GrammarPoint, "id" | "title" | "status" | "ruleSlug" | "tagId">;

export interface DiscoverDeps {
  pools?: Partial<Record<DiscoverySource, PoolFetcher>>;
  loadProfile?: () => Promise<MasteryProfile>;
  grammarPoints?: () => Promise<PointRef[]>;
  /** Analyze one sentence. Defaults to the grammar analyzer with the vetted points read once per call. */
  analyze?: (sentence: string) => Promise<AnalyzeSentenceResult>;
  tokenizeFn?: typeof tokenize;
  /** Ask Renshuu about the candidates' unknown words (a few, cached) and return the updated profile. */
  lookUpWords?: (lemmas: string[], profile: MasteryProfile) => Promise<MasteryProfile>;
}

/** Pool order: earlier pools win when two return the same sentence. */
const POOL_ORDER: DiscoverySource[] = ["renshuu", "tatoeba", "bank", "ai-lesson"];

interface ResolvedTarget {
  target: DiscoveryTarget;
  search: string;
  tagId: string | null;
}

const UNLINKED = (title: string) =>
  `Grammar point "${title}" isn't linked to an analyzer rule yet, so TripTap ` +
  "can't tell which sentences use it. Link it first (Grammar → Link rules in TripTap).";

function findPoint(points: PointRef[], target: string): PointRef | undefined {
  const pattern = normalizePattern(target);
  return (
    points.find(p => p.id === target) ??
    points.find(p => p.ruleSlug === target) ??
    (pattern ? points.find(p => normalizePattern(p.title) === pattern) : undefined)
  );
}

async function resolveGrammar(
  query: IPlusOneQuery,
  points: PointRef[],
  target: string,
): Promise<ResolvedTarget | null> {
  const point = findPoint(
    points.filter(p => p.status === "settled"),
    target,
  );
  if (!point) {
    const unsettled = findPoint(points, target);
    if (unsettled && query.targetKind === "grammar") {
      throw new DiscoveryError(
        `Grammar point "${unsettled.title}" is ${unsettled.status}, not settled. Only ` +
          "settled points can be discovery targets.",
        422,
      );
    }
    return null;
  }
  const rule = RULES.find(r => r.slug === point.ruleSlug);
  if (!rule) throw new DiscoveryError(UNLINKED(point.title), 422);
  return {
    target: {
      kind: "grammar",
      grammarPointId: point.id,
      label: point.title,
    },
    search:
      query.search?.trim() || rule.search || ruleCores(rule)[0] || normalizePattern(point.title),
    tagId: point.tagId,
  };
}

async function resolveTarget(
  query: IPlusOneQuery,
  deps: Required<DiscoverDeps>,
): Promise<ResolvedTarget> {
  const target = normalizeText(query.target);
  if (!target) throw new DiscoveryError("target is empty", 400);
  const kind = query.targetKind ?? "auto";

  if (kind !== "vocab") {
    const grammar = await resolveGrammar(query, await deps.grammarPoints(), target);
    if (grammar) return grammar;
    if (kind === "grammar") {
      throw new DiscoveryError(
        `No grammar point matches "${target}". Use a settled point's id, rule slug or ` +
          "title (GET /api/grammar-points?status=settled).",
        404,
      );
    }
  }

  // A conjugated word (食べた) is searched and matched by its dictionary form.
  // Only an inflection trails the word (た, て, ない, ている); a compound like 日本語 stays whole.
  const tokens = await deps.tokenizeFn(target);
  const [head, ...rest] = tokens;
  const inflected =
    head &&
    isContentToken(head) &&
    rest.every(
      t =>
        t.pos === "auxiliary" ||
        t.pos === "particle" ||
        t.pos === "symbol" ||
        (t.pos === "verb" && t.posDetail === "非自立"),
    );
  const lemma = inflected ? lemmaOf(head) : target;
  return {
    target: {
      kind: "vocab",
      lemma,
      label: lemma,
    },
    search: query.search?.trim() || lemma,
    tagId: null,
  };
}

function resolveDeps(deps: DiscoverDeps): Required<DiscoverDeps> {
  let vetted: ReturnType<typeof defaultVettedGrammarLookup> | null = null;
  return {
    pools: {
      ...DEFAULT_POOLS,
      ...deps.pools,
    },
    loadProfile: deps.loadProfile ?? (() => loadMasteryProfile()),
    grammarPoints: deps.grammarPoints ?? (() => listGrammarPoints()),
    analyze:
      deps.analyze ??
      ((sentence: string) => {
        vetted ??= defaultVettedGrammarLookup();
        const once = vetted;
        return analyzeSentence(
          {
            sentence,
          },
          {
            lookup: () => once,
          },
        );
      }),
    tokenizeFn: deps.tokenizeFn ?? tokenize,
    lookUpWords: deps.lookUpWords ?? lookUpUnknownRenshuuWords,
  };
}

/** Find i+1 sentences for a word or grammar point. Throws {@link DiscoveryError} for a bad request. */
export async function discoverIPlusOne(
  query: IPlusOneQuery,
  overrides: DiscoverDeps = {},
): Promise<DiscoverySet> {
  const deps = resolveDeps(overrides);
  const parsedQuota = parseQuota(query.quota ?? DEFAULT_DISCOVERY_QUOTA);
  if ("error" in parsedQuota) throw new DiscoveryError(parsedQuota.error, 400);
  const quota = parsedQuota.quota;
  const maxUnknown = query.maxUnknown ?? DEFAULT_MAX_UNKNOWN;
  const simple = query.simple ?? DEFAULT_SIMPLE_MODE;
  const parsedBaseline = parseSimpleGrammar(query.simpleGrammar ?? DEFAULT_SIMPLE_GRAMMAR);
  if ("error" in parsedBaseline) throw new DiscoveryError(parsedBaseline.error, 400);
  const baseline = parsedBaseline.baseline;
  const isBaseline = (reading: GrammarReading) =>
    isBaselineGrammar(baseline, {
      slug: reading.slug,
      grammarPointId: reading.grammarPointId,
      level: RULE_JLPT[reading.slug] ?? null,
    });

  let override = null;
  if (query.profileOverride) {
    const parsed = parseProfileOverride(query.profileOverride);
    if ("error" in parsed) throw new DiscoveryError(parsed.error, 400);
    override = parsed.override;
  }

  const resolved = await resolveTarget(query, deps);

  const wanted = POOL_ORDER.filter(s => s === "ai-lesson" || s in quota);
  const results = await Promise.all(
    wanted.map(
      async source =>
        [
          source,
          await deps.pools[source]!({
            search: resolved.search,
            tagId: resolved.tagId,
          }),
        ] as const,
    ),
  );

  const failures = new Map<DiscoverySource, DiscoveryShortfall["reason"]>();
  const examined: DiscoverySet["examined"] = {};
  const seen = new Set<string>();
  const unique: Candidate[] = [];
  for (const [source, result] of results) {
    if (!result.ok) {
      failures.set(source, result.reason);
      continue;
    }
    examined[source] = result.candidates.length;
    for (const candidate of result.candidates) {
      const key = normalizeText(candidate.text);
      if (!key || key.length > ANALYZE_SENTENCE_MAX_LENGTH || seen.has(key)) continue;
      seen.add(key);
      // The pool it came from is the source, whatever the fetcher stamped on it.
      unique.push({
        ...candidate,
        source,
      });
    }
  }

  const analyzed: { candidate: Candidate; analysis: AnalyzeSentenceResult }[] = [];
  for (const candidate of unique)
    analyzed.push({
      candidate,
      analysis: await deps.analyze(candidate.text),
    });
  // Words met here that the profile doesn't know yet are looked up in Renshuu (a few per call, cached).
  const lemmas = analyzed.flatMap(({ analysis }) =>
    analysis.tokens.filter(isContentToken).map(lemmaOf),
  );
  const baseProfile = await deps.lookUpWords(lemmas, await deps.loadProfile());
  const profile = override ? applyOverride(baseProfile, override) : baseProfile;

  const passing = new Map<DiscoverySource, DiscoverySentence[]>();
  for (const { candidate, analysis } of analyzed) {
    const assessment = assessCandidate(analysis, resolved.target, profile, isBaseline);
    if (!assessment || assessment.plusN > maxUnknown) continue;
    const sentence: DiscoverySentence = {
      source: candidate.source,
      ref: candidate.ref,
      text: analysis.sentence,
      reading: candidate.reading,
      translation: candidate.translation,
      newParts: assessment.newParts,
      plusN: assessment.plusN,
      coverage: assessment.coverage,
      score: scoreCandidate(assessment, analysis.sentence),
      simple: assessment.simple,
      grammar: analysis.matches,
      unvettedRules: [
        ...new Set(analysis.unrecognized.flatMap(u => (u.ruleSlug ? [u.ruleSlug] : []))),
      ],
      license: candidate.license,
      fallback: false,
    };
    passing.set(candidate.source, [...(passing.get(candidate.source) ?? []), sentence]);
  }

  const { sentences, shortfall, simpleSkipped } = fillQuotas(passing, quota, failures, simple);

  return {
    target: {
      kind: resolved.target.kind,
      id: resolved.target.kind === "grammar" ? resolved.target.grammarPointId : null,
      label: resolved.target.label,
      search: resolved.search,
    },
    maxUnknown,
    simple,
    simpleGrammar: baseline,
    simpleSkipped,
    sentences,
    shortfall,
    examined,
    profile: {
      knownThreshold: KNOWN_THRESHOLD,
      vocabUnits: profile.vocab.size,
      grammarUnits: profile.grammar.size,
      overridden: override !== null,
    },
  };
}
