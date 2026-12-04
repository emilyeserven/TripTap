/**
 * Field descriptions and the documented `Vocab` shape, shared by the vocab routes and every route
 * that returns vocab items (e.g. a sentence's linked vocab). See `./docs.ts`.
 */

import type { Schema } from "@/routes/schemas/docs";

import { bool, nullableStr, obj, str } from "@/routes/schemas/docs";

/** Descriptions for the vocab create/update body fields. */
export const vocabFieldDescriptions = {
  term: "The word, e.g. 毎朝. Required.",
  reading: "Reading, e.g. まいあさ.",
  meaning: "Meaning in English; null until defined.",
  language: "Target language, e.g. `Japanese`. Required.",
  sourceId: "The Origin (GET /api/sources) it came from.",
  page: "Location within the origin.",
  tags: "Comma-separated free-text tags.",
  notes: "Free-form notes.",
  starred: "Starred for practice.",
  captureId: "The capture (OCR) it was mined from.",
};

/** Server-set vocab fields. */
const vocabServerFields: Record<string, Schema> = {
  id: str("Vocab id (UUID)."),
  hasAudio: bool("An audio clip is stored (GET /api/vocab/{id}/audio)."),
  hasImage: bool("An image is stored (GET /api/vocab/{id}/image)."),
  queueState: str("Where it stands in the Renshuu queue: `queued`, `added` or `ejected`."),
  renshuuStatus: str("What Renshuu said: `unchecked`, `available`, `studying` or `not_found`."),
  renshuuWordId: nullableStr("Renshuu's id for the matching word, once found."),
  renshuuCheckedAt: nullableStr("Last Renshuu lookup (ISO), or null."),
  createdAt: str("Added (ISO timestamp)."),
};

/** The documented `Vocab` item. */
export const vocabSchema: Schema = obj("A vocab item: a word on its way to Renshuu.", {
  ...vocabServerFields,
  term: str(vocabFieldDescriptions.term),
  reading: nullableStr(vocabFieldDescriptions.reading),
  meaning: nullableStr(vocabFieldDescriptions.meaning),
  language: str(vocabFieldDescriptions.language),
  sourceId: nullableStr(vocabFieldDescriptions.sourceId),
  page: nullableStr(vocabFieldDescriptions.page),
  tags: nullableStr(vocabFieldDescriptions.tags),
  notes: nullableStr(vocabFieldDescriptions.notes),
  starred: bool(vocabFieldDescriptions.starred),
  captureId: nullableStr(vocabFieldDescriptions.captureId),
});
