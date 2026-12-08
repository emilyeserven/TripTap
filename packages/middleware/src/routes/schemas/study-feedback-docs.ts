/**
 * Documentation-only response schemas for study feedback. They mirror
 * `types/src/study-feedback.ts`; see `./docs.ts` for why they are not real response schemas.
 */

import type { DocResponsesConfig } from "@/routes/schemas/docs";

import {
  arr,
  errorResponse,
  nullableStr,
  num,
  obj,
  str,
  validationError,
} from "@/routes/schemas/docs";

export const unitSchema = obj(
  'A unit: `{ kind: "vocab", lemma }` (a word, by dictionary form) or ' +
    '`{ kind: "grammar", grammarPointId }`.',
  {
    kind: str("`vocab` or `grammar`."),
    lemma: str("Dictionary form of the word (vocab only)."),
    grammarPointId: str("Grammar point id (grammar only)."),
  },
);

const change = obj("How one unit's mastery moved.", {
  unit: unitSchema,
  label: str("The word, or the grammar point's title."),
  role: str(
    "`target` (what was practised), `blamed` (the least-known other part of a hard sentence, reported even " +
      "when it didn't move) or `other`.",
  ),
  before: num("Mastery before, 0–1. 0.7 and up counts as known."),
  after: num("Mastery after, 0–1."),
});

export const feedbackResultDocs: DocResponsesConfig = {
  docResponses: {
    201: obj("The rating was recorded.", {
      id: str("Feedback id."),
      difficulty: str("`easy`, `i+1` or `hard`."),
      createdAt: str("When it was recorded (ISO 8601)."),
      changes: arr(
        'What moved. Tell the learner in plain words (e.g. "食べる is now known").',
        change,
      ),
      suggestQueue: arr(
        "Words you may **offer** to queue: the blamed word of a hard sentence that is neither in " +
          "Renshuu nor in TripTap's queue. Queue only if the learner agrees (`POST /api/vocab/offer`).",
        obj("One word.", {
          lemma: str("Dictionary form."),
          label: str("Display label."),
        }),
      ),
    }),
    400: errorResponse(
      "Invalid input: a target word that isn't in the sentence, or a grammar point that doesn't " +
        "exist or isn't settled. The message says which.",
    ),
    503: errorResponse(
      "The tokenizer is not ready (it loads on first use). Retry after a few seconds.",
    ),
  },
};

export const feedbackListDocs: DocResponsesConfig = {
  docResponses: {
    200: arr(
      "Recent ratings, newest first.",
      obj("One rating.", {
        id: str("Feedback id."),
        difficulty: str("`easy`, `i+1` or `hard`."),
        sentenceSource: str(
          "`renshuu`, `tatoeba`, `bank`, `ai-lesson`, or `text` when no `ref` was sent.",
        ),
        sentenceRef: nullableStr("The sentence's id at its source, if sent."),
        sentenceText: str("The sentence."),
        target: {
          ...unitSchema,
          nullable: true,
          description: "What was practised, or null.",
        },
        grammarPointId: nullableStr("The grammar point practised, if any."),
        units: arr(
          "Every word and vetted grammar point found in the sentence when it was rated.",
          unitSchema,
        ),
        createdAt: str("When (ISO 8601)."),
      }),
    ),
    400: validationError,
  },
};
