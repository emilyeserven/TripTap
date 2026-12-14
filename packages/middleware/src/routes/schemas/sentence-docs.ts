/**
 * Field descriptions and documentation-only response schemas for the sentence routes
 * (`routes/sentences.ts`), mirroring `types/src/sentence.ts`. See `./docs.ts`.
 */

import type { Schema } from "@/routes/schemas/docs";

import { arr, bool, errorResponse, int, nullableStr, obj, str } from "@/routes/schemas/docs";
import { vocabSchema } from "@/routes/schemas/vocab-docs";

/** Descriptions for every create/update body field, reused on the documented response. */
export const sentenceFieldDescriptions = {
  text: "The sentence in the target language, e.g. 毎朝コーヒーを飲みます。 Required.",
  language: "Target language, e.g. `Japanese`. Required.",
  kind:
    "`bank` (reference example, the default), `mine` (learner-written, goes through correction) or " +
    "`practice` (a study card with a worksheet).",
  translation:
    "Meaning in English. For `mine` it is the meaning the learner intended. Null when untranslated.",
  source: "Legacy free-text origin. Prefer `sourceId`.",
  sourceId: "The Origin (GET /api/sources) it came from, or null.",
  page: "Location within the origin, e.g. `p. 12`.",
  captureId: "The capture (OCR) it was mined from, or null.",
  derivedFromId:
    "The sentence this one derives from: a practice card's bank sentence, a mine sentence's practice " +
    "card, or a promoted bank row's original.",
  authorship:
    "Who produced the Japanese: `me`, `published` (a real source), `sentence_bank` (Tatoeba, Renshuu) or " +
    "`ai`. Omit to infer it from the row; null means unknown.",
  textLevel: "`graded` or `native`, overriding the Origin's. Null inherits the Origin's level.",
  sortState:
    "`unsorted`, `kept` or `set_aside`. Defaults to `unsorted` for bank, `kept` for mine and practice.",
  externalProvider:
    "The sentence bank it was imported from (`tatoeba` or `renshuu`). Stored only with `externalId`.",
  externalId: "The entry's id in `externalProvider`.",
  notes: "Free-form notes.",
  tags: "Comma-separated free-text tags (unrelated to `terms`).",
  terms: "Bookmarks-app tags across the four channels (vocabulary, grammar, general, resource).",
  themeIds: "TripTap theme ids (GET /api/themes): what the sentence is about.",
  vocabIds:
    "Vocab items to link (replaces the links). Write-only: read links with GET /api/sentences/{id}/vocab.",
  shadowable: "Good to shadow? true, false, or null for undecided.",
  needsCorrection:
    "Still needs correction. Defaults to false for bank, true for mine and practice.",
  correction: "The corrected sentence, once corrected.",
  writingId: "Mine: the writing it was promoted from.",
  lessonId: "Mine: the tutor lesson it was added from.",
  actualMeaning: "Mine: what the sentence as written actually says.",
  explanation: "Mine: prose note explaining the correction.",
  incorrectGrammarTerms: "Mine: grammar tags for what was used wrongly.",
  reasons:
    "Mine: why it was wrong, as drill-reason refs `{ categoryId, subcategoryId?, reasonId? }`.",
  marks: "Learner-marked spans of `text`: `{ start, end, correct }`.",
  readingNote: "Practice: the learner's note on how to read the tricky parts.",
  target: "Practice: the one thing the sentence teaches.",
  targetKind: "Practice: `word`, `grammar`, `idiom`, `collocation` or `reading`.",
  comprehension: "Practice: `ready`, `studying` or `skip`.",
  guess: "Practice: the pre-lookup guess at the meaning.",
  literal: "Practice: literal/structural gloss.",
  register: "Practice: politeness/register label, e.g. `casual (タメ口)`.",
  nuance: "Practice: who says this, to whom, and what would be wrong instead.",
  words: "Practice: unknown words `{ w, r, m }` (word, reading, meaning).",
  grammar: "Practice: grammar points `{ p, n }` (pattern, note).",
  passes:
    "Practice: completed study passes `{ read, guess, lookup, produce, card }` (true or a note each).",
};

/** Server-set fields on a sentence. */
export const sentenceServerFields: Record<string, Schema> = {
  id: str("Sentence id (UUID)."),
  reading: {
    ...arr(
      "Furigana tokens `{ t, r }` (text, reading or null), generated server-side. Null until generated.",
      obj("A token.", {
        t: str("Text."),
        r: nullableStr("Reading, or null for kana."),
      }),
    ),
    nullable: true,
  },
  readingError: nullableStr("Why the last furigana generation failed, or null."),
  hasAudio: bool("An audio clip is stored (GET /api/sentences/{id}/audio)."),
  hasImage: bool("An image is stored (GET /api/sentences/{id}/image)."),
  vocabCount: int("How many vocab items are linked."),
  createdAt: str("Added (ISO timestamp)."),
};

export const noMedia = (what: string) => errorResponse(`\`No ${what} for this sentence\`.`);

export const vocabLinksSchema = arr(
  "The vocab items linked to the sentence, by term.",
  vocabSchema,
);
