/**
 * Wire contract for `GET`/`POST /api/grammar/analyze-sentence` — the deterministic grammar parser.
 *
 * The API is the "engine": it tokenizes a Japanese sentence, matches it against code-reviewed rules,
 * and reports which grammar points it found, where, and why. An LLM consuming this is the
 * "presenter": it explains the points, but never invents them.
 *
 * The vetting gate: a {@link GrammarReading} only ever carries the id of a *vetted* grammar point.
 * A rule whose point isn't vetted (or doesn't exist yet) still runs, but its hits are reported under
 * {@link AnalyzeSentenceResult.unrecognized} with the rule's slug — never as a grammar point id.
 */

/** Coarse part of speech, normalized away from any one dictionary's tag set. */
export const ANALYZED_POS = [
  "noun",
  "pronoun",
  "verb",
  "adjective",
  "adjectival-noun",
  "adverb",
  "particle",
  "auxiliary",
  "conjunction",
  "prefix",
  "interjection",
  "symbol",
  "other",
] as const;
export type AnalyzedPos = (typeof ANALYZED_POS)[number];

/**
 * Conjugation form, normalized. `continuative` is the 連用形 family (including the た/て-connecting
 * euphonic forms), `irrealis` the 未然形 family (including the volitional-connecting form).
 */
export const CONJ_FORMS = [
  "plain",
  "continuative",
  "irrealis",
  "conditional",
  "imperative",
  "attributive",
  "contracted",
  "none",
] as const;
export type ConjForm = (typeof CONJ_FORMS)[number];

/** One morpheme from the tokenizer. Offsets index into {@link AnalyzeSentenceResult.sentence}. */
export interface AnalyzedToken {
  surface: string;
  /** Dictionary form (食べ → 食べる). */
  lemma: string;
  /** Katakana reading, or null for unknown words. */
  reading: string | null;
  pos: AnalyzedPos;
  /** The tokenizer's raw part-of-speech detail (e.g. 非自立, 接続助詞), kept for rules and debugging. */
  posDetail: string | null;
  /** Raw conjugation type (e.g. 五段・ラ行), or null. */
  conjType: string | null;
  conjForm: ConjForm;
  start: number;
  end: number;
}

export interface TextSpan {
  start: number;
  end: number;
  text: string;
}

/** One reason a reading was chosen — the "linguistic facts" the presenter explains from. */
export interface GrammarEvidence {
  /** Machine-readable clue name, e.g. `te-form-before-shimau`. */
  feature: string;
  /** Contribution to the score (phase 1 rules are unambiguous, so this is 1). */
  weight: number;
  /** Indexes into `tokens` the clue was read from. */
  tokens: number[];
}

/** One interpretation of a span, tied to a vetted grammar point. */
export interface GrammarReading {
  grammarPointId: string;
  /** Stable rule key, e.g. `te-shimau`. */
  slug: string;
  title: string;
  /** 0–1. Readings for one span sum to at most 1. */
  confidence: number;
  evidence: GrammarEvidence[];
  /** Optional lookup metadata from the grammar point — never used to rank or gate anything. */
  jlpt?: string | null;
  renshuuGrammarId?: string | null;
}

export interface GrammarMatch {
  span: TextSpan;
  /** Inclusive start, exclusive end, into `tokens`. */
  tokenRange: [number, number];
  /** Best first. More than one means the span has competing interpretations. */
  readings: GrammarReading[];
  /** True when the top two readings are within 0.25 of each other. */
  ambiguous: boolean;
  /** Index into `matches` of the match that contains this one (て inside てしまう), if any. */
  parentMatchIndex?: number;
}

/**
 * A span that looks grammatical but has no vetted grammar point behind it. `ruleSlug` is set when a
 * rule matched but its point isn't vetted yet; it is a hint for a human, not a grammar point id.
 */
export interface UnrecognizedSpan {
  span: TextSpan;
  tokenRange: [number, number];
  ruleSlug: string | null;
  reason: "point-not-vetted" | "no-rule";
}

export interface AnalyzeSentenceInput {
  sentence: string;
  /** Previous sentence(s), used by contextual disambiguation (phase 2). Accepted and ignored for now. */
  context?: string;
  /** Readings below this confidence are dropped. Default 0.15. */
  minConfidence?: number;
}

export interface AnalyzeSentenceResult {
  /** The sentence after NFKC normalization; every offset indexes into this. */
  sentence: string;
  tokens: AnalyzedToken[];
  matches: GrammarMatch[];
  unrecognized: UnrecognizedSpan[];
  engine: {
    tokenizer: string;
    /** Changes whenever the rule set or the set of vetted points changes. */
    rulesVersion: string;
  };
}

/** Upper bound on `sentence` length, shared by the route schema and the client. */
export const ANALYZE_SENTENCE_MAX_LENGTH = 500;

/* ── Linking grammar points to rules ──────────────────────────────────────────────────────────── */

/** One analyzer rule, and the settled points currently linked to it (`GET /api/grammar/rules`). */
export interface GrammarRuleSummary {
  slug: string;
  title: string;
  linkedPointIds: string[];
}

/** A candidate rule for a grammar point, with the reasons it was proposed. */
export interface RuleLinkCandidate {
  slug: string;
  title: string;
  /** Higher is stronger. Title evidence counts up to 3, example-sentence evidence up to 2. */
  score: number;
  /** Plain-language reasons, e.g. `title matches "てしまう"`, `fires in 4 of 5 examples`. */
  reasons: string[];
  /** Settled points other than this one already linked to the rule. */
  alsoLinkedTo: string[];
}

/** One settled grammar point and its proposed rule (`GET /api/grammar/rule-links/suggestions`). */
export interface RuleLinkSuggestion {
  pointId: string;
  title: string;
  nuance: string | null;
  /** The rule the point is linked to now, or null. */
  currentSlug: string | null;
  /** The best candidate, or null when nothing cleared the bar. */
  suggestion: RuleLinkCandidate | null;
  /** Runner-up candidates, best first. */
  alternatives: RuleLinkCandidate[];
  /** How many example sentences were checked against the rules. */
  examplesChecked: number;
}
