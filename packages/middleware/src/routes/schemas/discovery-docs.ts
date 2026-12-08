/**
 * Documentation-only response schemas for i+1 discovery. They mirror `types/src/discovery.ts`; see
 * `./docs.ts` for why they are not real response schemas.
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
import { grammarMatch } from "@/routes/schemas/grammar-docs";

const span = obj("Where it sits in the sentence's `text`, for highlighting.", {
  start: int("Start offset (inclusive) into `text`."),
  end: int("End offset (exclusive)."),
  text: str("The text of the span."),
});

const newPart = obj("One part of the sentence the learner doesn't know yet.", {
  span,
  unit: obj(
    'What it is: `{ kind: "vocab", lemma }` (a word, by dictionary form) or ' +
      '`{ kind: "grammar", grammarPointId }`.',
    {
      kind: str("`vocab` or `grammar`."),
      lemma: str("Dictionary form of the word (vocab only)."),
      grammarPointId: str(
        "Grammar point id (grammar only): GET /api/grammar-points/{id} for details.",
      ),
    },
  ),
  role: str(
    "`target` (what was asked for) or `extra` (the additional new part of an i+2 sentence).",
  ),
  status: str(
    "`new` (not known yet) or `known` (only ever on the target, when the learner already knows it).",
  ),
  mastery: num("Current mastery, 0–1 (0 when TripTap has no record of it)."),
  label: str(
    "The word with its reading (and meaning when TripTap has one), or the grammar point's title. " +
      "Explain from this; don't invent a gloss TripTap didn't give.",
  ),
  inQueue: bool("The word is already in TripTap's vocab queue (always false for grammar)."),
});

const sentence = obj("One discovered sentence.", {
  source: str(
    "Which provider supplied it: `renshuu`, `tatoeba`, `bank` (the learner's sentence bank), or " +
      "`ai-lesson` for a fallback. It's the `quota` source the sentence counts toward, so use it to check the quota " +
      "was met and to attribute the sentence.",
  ),
  ref: obj(
    'Where the sentence lives: `{ source: "renshuu" | "tatoeba", externalId }` or ' +
      '`{ source: "bank" | "ai-lesson", id }` (bank ids are TripTap sentence ids).',
    {
      source: str("`renshuu`, `tatoeba`, `bank` or `ai-lesson`."),
      externalId: str("Renshuu reibun id or Tatoeba sentence id."),
      id: str("TripTap id (bank sentence or AI-lesson sentence)."),
    },
  ),
  text: str("The sentence (NFKC-normalized). Every span indexes into this."),
  reading: arr(
    "Furigana segments, or null.",
    obj("One segment.", {
      t: str("Text."),
      r: nullableStr("Its reading, or null when it needs none."),
    }),
  ),
  translation: nullableStr("English translation, or null."),
  newParts: arr(
    'Everything new to the learner, target first. **Present these as "what\'s new here".**',
    newPart,
  ),
  plusN: int("`newParts.length`: 1 = i+1, 2 = i+2."),
  coverage: num("Share of the sentence's content words already known, 0–1."),
  score: num("Ranking score, higher first; only meaningful within one response."),
  simple: bool(
    "True when the sentence is overly simple: 7 characters or shorter (punctuation and spaces not " +
      "counted), or at most one content word besides the target and no other grammar point outside the " +
      "`simpleGrammar` baseline (default N5). The `simple` query parameter limits or drops these.",
  ),
  grammar: arr(
    "Vetted grammar found in the sentence (the analyzer's `matches`; spans index `text`, `tokenRange` " +
      "indexes the analyzer's tokens, which are not included here: call GET /api/grammar/analyze-sentence for them).",
    grammarMatch,
  ),
  unvettedRules: arr(
    "Rules that fired on grammar the learner hasn't vetted. Informational only: never new parts, " +
      "never present them as grammar points.",
    {
      type: "string",
    },
  ),
  license: nullableStr(
    "Attribution that must be shown with the sentence (Tatoeba is CC BY), or null.",
  ),
  fallback: bool(
    "True for an AI-lesson sentence used only because a quota fell short. Say so when presenting it.",
  ),
});

export const iPlusOneDocs: DocResponsesConfig = {
  docResponses: {
    200: obj("The discovery set.", {
      target: obj("What was searched for.", {
        kind: str("`vocab` or `grammar`."),
        id: nullableStr("The grammar point id for a grammar target, else null."),
        label: str("The word (dictionary form) or the grammar point's title."),
        search: str("The text the searches ran with. Pass `search` to try another form."),
      }),
      maxUnknown: int("New parts allowed per sentence, the target included."),
      simple: str("How overly simple sentences were treated: `include`, `limit-one` or `exclude`."),
      simpleGrammar: obj("The simple-grammar baseline the `simple` flags were judged with.", {
        level: nullableStr(
          "JLPT level (`N5`…`N1`): grammar at or below it is simple. Null for none.",
        ),
        points: arr("Grammar point ids or rule slugs named as simple outright.", {
          type: "string",
        }),
      }),
      simpleSkipped: int(
        "Sentences that passed the filter but were left out for being overly simple. When a " +
          "quota falls short because of this, say so.",
      ),
      sentences: arr("Best first, then any AI-lesson fallback sentences.", sentence),
      shortfall: arr(
        "Sources that returned fewer sentences than asked. Report these; never pad with " +
          "sentences of your own.",
        obj("One gap.", {
          source: str("The source."),
          wanted: int("How many were asked for."),
          got: int("How many passed."),
          reason: str(
            "`not-enough-matches`, `not-configured` (e.g. no Renshuu API key) or `unavailable` (the " +
              "upstream failed).",
          ),
        }),
      ),
      examined: obj("How many candidates each source returned before filtering.", {
        "renshuu": int("Renshuu candidates."),
        "tatoeba": int("Tatoeba candidates."),
        "bank": int("Bank candidates."),
        "ai-lesson": int("AI-lesson candidates."),
      }),
      profile: obj("What the learner profile behind this call held.", {
        knownThreshold: num("A unit counts as known at or above this mastery (0.7)."),
        vocabUnits: int("Words TripTap has a mastery record for."),
        grammarUnits: int("Grammar points with an explicit mastery (goal points)."),
        overridden: bool("True when `profileOverride` was applied."),
      }),
    }),
    400: validationError,
    404: errorResponse("No grammar point matches `target` (only with `targetKind=grammar`)."),
    422: errorResponse(
      "The grammar point can't be a target yet: it isn't settled, or isn't linked to an analyzer rule.",
    ),
    503: errorResponse(
      "The tokenizer is not ready (it loads on first use). Retry after a few seconds.",
    ),
  },
};
