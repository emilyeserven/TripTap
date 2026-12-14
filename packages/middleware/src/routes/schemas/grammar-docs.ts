/**
 * Documentation-only response schemas for the grammar analyzer and grammar-point routes. They mirror
 * `types/src/grammar-analysis.ts` and `types/src/grammar-point.ts`; see `./docs.ts` for why they are
 * not real response schemas.
 */

import type { DocResponsesConfig } from "@/routes/schemas/docs";

import {
  arr,
  bool,
  errorResponse,
  int,
  nullableStr,
  num,
  obj,
  str,
  validationError,
} from "@/routes/schemas/docs";

const ints = (description: string) =>
  arr(description, {
    type: "integer",
  });
const strings = (description: string) =>
  arr(description, {
    type: "string",
  });

const span = obj("A slice of the normalized sentence.", {
  start: int("Start offset (inclusive) into `sentence`."),
  end: int("End offset (exclusive)."),
  text: str("The text of the span."),
});
const tokenRange = {
  ...ints("[start, endExclusive] indexes into `tokens`."),
  minItems: 2,
  maxItems: 2,
};

/** One `GrammarMatch`: also embedded in i+1 discovery results. */
export const grammarMatch = obj("One match.", {
  span,
  tokenRange,
  readings: arr(
    "Interpretations, best first. More than one means competing readings.",
    obj("One reading.", {
      grammarPointId: str("The grammar point id: GET /api/grammar-points/{id} for details."),
      slug: str("The analyzer rule, e.g. `te-shimau`."),
      title: str("Grammar point title, e.g. 〜てしまう."),
      confidence: num("0–1. Readings of one span sum to at most 1."),
      evidence: arr(
        "Why it was chosen: explain from these.",
        obj("One clue.", {
          feature: str("Machine-readable clue, e.g. `te-form`."),
          weight: num("Its contribution to the score."),
          tokens: ints("Indexes into `tokens` the clue was read from."),
        }),
      ),
      jlpt: nullableStr("JLPT level from the grammar point, if recorded. Lookup info only."),
      renshuuGrammarId: nullableStr("renshuu.org grammar id, if known. Lookup info only."),
    }),
  ),
  ambiguous: bool(
    "True when the top two readings are within 0.25: present every reading with its confidence.",
  ),
  parentMatchIndex: int(
    "Index into `matches` of the match containing this one (absent when top-level).",
  ),
});

const analyzeResult = obj("The analysis. Explain only what is in it.", {
  sentence: str("The sentence after NFKC normalization. Every offset indexes into this."),
  tokens: arr(
    "Morphemes, in order.",
    obj("One morpheme.", {
      surface: str("The text as written."),
      lemma: str("Dictionary form (忘れ → 忘れる)."),
      reading: nullableStr("Katakana reading; null for unknown words."),
      pos: str(
        "Coarse part of speech: noun, pronoun, verb, adjective, adjectival-noun, adverb, particle, auxiliary, " +
          "conjunction, prefix, interjection, symbol or other.",
      ),
      posDetail: nullableStr("The tokenizer's raw detail tag (e.g. 接続助詞)."),
      conjType: nullableStr("Raw conjugation type (e.g. 一段), or null."),
      conjForm: str(
        "plain, continuative, irrealis, conditional, imperative, attributive, contracted or none.",
      ),
      start: int("Start offset into `sentence`."),
      end: int("End offset (exclusive)."),
    }),
  ),
  matches: arr(
    "Vetted grammar found (settled points linked to a rule), outermost first.",
    grammarMatch,
  ),
  unrecognized: arr(
    "Grammatical-looking spans that are not in the learner's vetted list.",
    obj("One span.", {
      span,
      tokenRange,
      ruleSlug: nullableStr(
        "The rule that fired (a hint, not a grammar point id); null when no rule covers it.",
      ),
      reason: str("`point-not-vetted` (a rule fired but no settled point is linked) or `no-rule`."),
    }),
  ),
  engine: obj("Engine identity.", {
    tokenizer: str("Tokenizer name, e.g. `kuromoji-ipadic`."),
    rulesVersion: str("Changes whenever the rules or the vetted points change."),
  }),
});

export const analyzeDocs: DocResponsesConfig = {
  docResponses: {
    200: analyzeResult,
    400: validationError,
    503: errorResponse(
      "The tokenizer is not ready (it loads on first use). Retry after a few seconds.",
    ),
  },
};

export const rulesDocs: DocResponsesConfig = {
  docResponses: {
    200: arr(
      "Every analyzer rule.",
      obj("One rule.", {
        slug: str("Rule slug: the value of a grammar point's `ruleSlug`."),
        title: str("Rule title."),
        linkedPointIds: strings(
          "Settled grammar points linked to it. Empty means its hits come back as `unrecognized`.",
        ),
      }),
    ),
  },
};

const candidate = obj("A proposed rule.", {
  slug: str("Rule slug."),
  title: str("Rule title."),
  score: num(
    "Higher is stronger. Title evidence counts up to 3, example-sentence evidence up to 2.",
  ),
  reasons: strings("Plain-language reasons, e.g. `fires in 4 of 5 examples`."),
  alsoLinkedTo: strings("Other settled points already linked to this rule."),
});

export const ruleLinkSuggestionsDocs: DocResponsesConfig = {
  docResponses: {
    200: arr(
      "One proposal per settled grammar point. Proposals only.",
      obj("One point's proposal.", {
        pointId: str("Grammar point id."),
        title: str("Grammar point title."),
        nuance: nullableStr("Its nuance."),
        currentSlug: nullableStr("The rule it is linked to now, or null."),
        suggestion: {
          ...candidate,
          nullable: true,
          description: "The best candidate, or null when no rule fits.",
        },
        alternatives: arr("Runner-up candidates, best first.", candidate),
        examplesChecked: int("How many example sentences were run against the rules."),
      }),
    ),
  },
};

const example = obj("An example sentence.", {
  jp: str("Japanese."),
  en: str("English."),
});

/** `GrammarPoint`, documented for `/docs`. */
const grammarPoint = obj("A grammar point.", {
  id: str("Grammar point id (also the id of the grammar note or AI-lesson pattern it came from)."),
  title: str("The pattern, e.g. は or 〜たいんですが."),
  nuance: nullableStr("Short descriptor telling this usage apart, e.g. `topic marker`."),
  summary: nullableStr("Explanation."),
  constructions: arr(
    "How it is built.",
    obj("One construction.", {
      id: str("Construction id."),
      pattern: str("The pattern, e.g. 〜ないといけない."),
      meaning: nullableStr("English meaning template."),
      note: nullableStr("Explanation of this construction."),
    }),
  ),
  relations: arr(
    "Related grammar the learner declared.",
    obj("One relation.", {
      tagId: str("Related grammar tag id."),
      tagName: str("Its name."),
      kind: str("`similar` or `antonym`."),
      note: nullableStr("Why."),
    }),
  ),
  resources: arr(
    "Where to study it.",
    obj("One resource.", {
      id: str("Bookmark id, or a generated id for a freeform entry."),
      title: str("Title."),
      url: nullableStr("Link."),
      note: nullableStr("Locator, e.g. `Genki I p.42`."),
    }),
  ),
  examples: arr("Example sentences.", example),
  easyExamples: arr("Simpler (N4) examples; empty when single-level.", example),
  starred: bool("Starred by the learner."),
  tagId: nullableStr("Grammar Source tag id, when tied to one."),
  tagName: nullableStr("That tag's name."),
  renshuuGrammarId: nullableStr("The matching renshuu.org grammar id, once known."),
  renshuuGrammarUrl: nullableStr(
    "That entry's page on renshuu.org (link the learner here), else null.",
  ),
  ruleSlug: nullableStr("The analyzer rule it is linked to; null when unlinked."),
  origin: str(
    "`note` (copied from a learner-written grammar note), `ai_lesson`, or `created` (made with POST " +
      "/api/grammar-points).",
  ),
  status: str("`settled` (vetted), `new` (unreviewed AI), `merged` or `dropped`."),
  mergedIntoId: nullableStr("The point it was folded into (`merged` only)."),
  aiLessonId: nullableStr("The AI lesson it came from (`ai_lesson` origin only)."),
  createdAt: str("Created (ISO)."),
  updatedAt: str("Last changed (ISO)."),
});

const notFound = errorResponse("`Grammar point not found`.");

export const listGrammarPointsDocs: DocResponsesConfig = {
  docResponses: {
    200: arr("Grammar points.", grammarPoint),
    400: validationError,
  },
};

export const getGrammarPointDocs: DocResponsesConfig = {
  docResponses: {
    200: grammarPoint,
    400: errorResponse("The id is not a UUID."),
    404: notFound,
  },
};

export const createGrammarPointDocs: DocResponsesConfig = {
  docResponses: {
    201: {
      ...grammarPoint,
      description:
        "The new point (`origin: created`). Check it: unknown body fields are dropped silently.",
    },
    400: errorResponse(
      "Invalid body (e.g. no `title`, or `status` other than `settled`/`new`), `Unknown ruleSlug " +
        "\\`…\\`: see GET /api/grammar/rules`, or a `renshuuGrammarId` that is neither an id nor a renshuu.org grammar " +
        "link.",
    ),
    409: obj("A `settled` or `new` point already has this title and nuance. Nothing was created.", {
      message: str("`A grammar point with this title and nuance already exists`."),
      existing: {
        ...grammarPoint,
        description:
          "The point it would duplicate. PATCH it instead, or retry with a `nuance` that tells the two " +
          "usages apart.",
      },
    }),
  },
};

export const updateGrammarPointDocs: DocResponsesConfig = {
  docResponses: {
    200: {
      ...grammarPoint,
      description: "The updated point. Check it: unknown body fields are dropped silently.",
    },
    400: errorResponse(
      "Invalid id or body, e.g. `body/status must be equal to one of the allowed values` for `merged`, " +
        "or a `renshuuGrammarId` that is neither an id nor a renshuu.org grammar link.",
    ),
    404: notFound,
  },
};

const condensePoint = {
  id: str("Grammar point id."),
  title: str("Title."),
  nuance: nullableStr("Nuance."),
  summary: nullableStr("Summary."),
  tagName: nullableStr("Grammar tag name."),
};

export const condenseExportDocs: DocResponsesConfig = {
  docResponses: {
    200: obj("Input for the condensing review.", {
      settled: arr("The curated set: merge targets.", obj("A settled point.", condensePoint)),
      new: arr(
        "The points to decide (one decision each).",
        obj("A new point.", {
          ...condensePoint,
          examples: arr("Its examples.", example),
          aiLessonTitle: nullableStr("The AI lesson it came from."),
        }),
      ),
    }),
  },
};

export const condenseApplyDocs: DocResponsesConfig = {
  docResponses: {
    200: obj("What was applied. Skipped decisions don't stop the rest.", {
      merged: int("Points merged."),
      kept: int("Points promoted to settled."),
      dropped: int("Points dropped."),
      skipped: arr(
        "Decisions not applied.",
        obj("One skip.", {
          id: str("The point the decision was about."),
          message: str("Why it was skipped."),
        }),
      ),
    }),
    400: validationError,
  },
};
