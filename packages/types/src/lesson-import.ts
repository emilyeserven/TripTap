/**
 * Tutor-lesson import: an LLM reads a lesson's raw notes and returns them as the app's structured data.
 *
 * The flow is paste-JSON like the AI-lesson import and the grammar condensing pass: the client builds a
 * prompt from the lesson (`client/src/content/lesson-import-prompt.md`), the learner runs it in any LLM
 * (or through the optional Hermes gateway), pastes the answer back, reviews every proposed item in a
 * confirm dialog, and only then `POST /api/lessons/:id/import` writes the ones they kept.
 *
 * What the answer can hold, and where each part lands:
 *  - `title` → the lesson's title (only offered when the lesson has none).
 *  - `words` → the lesson's Flagged words (`wordNotes`); a word with `queue: true` is also offered to the
 *    Renshuu vocab queue (`offerWords`, which skips blocked and already-queued words).
 *  - `homework` → the lesson's Homework items (title + notes, not done). The LLM can't know Library
 *    resource ids, so the learner assigns resources and sections afterwards on the edit page.
 *  - `sentences` → My Sentences linked to the lesson (`kind: "mine"`, `lessonId`), with the tutor's
 *    correction when the notes record one.
 *  - `grammar` → grammar points (origin `created`, status `new`), so they go through the condensing
 *    review instead of landing as settled points.
 *
 * The Zod schema is the one contract: the client validates the paste with it, and the import route's
 * body is the JSON Schema derived from it.
 */

import type { GrammarPoint } from "./grammar-point.js";
import type { LessonWordNote } from "./lesson.js";

import { z } from "zod";

import { findDuplicateGrammarPoint } from "./grammar-point.js";
import { isSameWord } from "./vocab-queue.js";

/** One word the tutor taught or the learner stumbled on. */
export const lessonImportWordSchema = z.strictObject({
  /** The word as written (kanji where normal). */
  word: z.string().min(1),
  /** Kana reading. */
  reading: z.string().nullable().optional(),
  /** Short English meaning. */
  meaning: z.string().nullable().optional(),
  /** Usage notes from the lesson (nuance, collocations, the tutor's explanation). */
  notes: z.string().nullable().optional(),
  /** `unknown` = new to the learner (the default); `shaky` = known but not solid. */
  status: z.enum(["shaky", "unknown"]).optional(),
  /** Also offer it to the Renshuu vocab queue. */
  queue: z.boolean().optional(),
});

/** One sentence from the lesson: something the learner said or wrote, or a model sentence. */
export const lessonImportSentenceSchema = z.strictObject({
  /** The Japanese as the learner said/wrote it (or the model sentence when there was no mistake). */
  text: z.string().min(1),
  /** Natural English translation of what was meant. */
  translation: z.string().nullable().optional(),
  /** The tutor's corrected version, when the notes record one. */
  correction: z.string().nullable().optional(),
  /** Why it was corrected. */
  explanation: z.string().nullable().optional(),
  /** What the uncorrected sentence actually says, when that differs from what was meant. */
  actualMeaning: z.string().nullable().optional(),
});

/** One piece of homework the tutor set. */
export const lessonImportHomeworkSchema = z.strictObject({
  /** What to do, e.g. "Exercises 3–5 on p. 42". */
  title: z.string().min(1),
  /** Details: instructions, due date, anything the tutor said about it. */
  notes: z.string().nullable().optional(),
});

/** One grammar point covered in the lesson. */
export const lessonImportGrammarSchema = z.strictObject({
  /** The pattern, e.g. "〜ておく". */
  title: z.string().min(1),
  /** A short disambiguator when the pattern has several uses, e.g. "preparation". */
  nuance: z.string().nullable().optional(),
  /** One or two sentences on what it does. */
  summary: z.string().nullable().optional(),
  /** Example sentences from the lesson. */
  examples: z
    .array(
      z.strictObject({
        jp: z.string().min(1),
        en: z.string().min(1),
      }),
    )
    .optional(),
});

/** The LLM's whole answer (and, filtered to what the learner kept, the import route's body). */
export const lessonImportSchema = z.strictObject({
  /** A short title for the lesson. Applied only when the lesson has none. */
  title: z.string().min(1).nullable().optional(),
  words: z.array(lessonImportWordSchema).optional(),
  homework: z.array(lessonImportHomeworkSchema).optional(),
  sentences: z.array(lessonImportSentenceSchema).optional(),
  grammar: z.array(lessonImportGrammarSchema).optional(),
});

/**
 * The same contract for reading an LLM's answer, except that unknown top-level keys are dropped
 * instead of refused. Models often echo the input's `date`, `tutor` or `notes` back beside the real
 * keys; that is harmless, so it shouldn't block the import. Inside items, stray fields are still an
 * error, since they usually mean a renamed field (`furigana` for `reading`) whose value would be lost.
 */
const lessonImportAnswerSchema = z.object(lessonImportSchema.shape);

/** JSON Schema (draft-07) derived from the Zod contract, used verbatim as the import route's body. */
export const lessonImportJsonSchema = z.toJSONSchema(lessonImportSchema, {
  target: "draft-7",
});

export type LessonImportWord = z.infer<typeof lessonImportWordSchema>;
export type LessonImportHomework = z.infer<typeof lessonImportHomeworkSchema>;
export type LessonImportSentence = z.infer<typeof lessonImportSentenceSchema>;
export type LessonImportGrammar = z.infer<typeof lessonImportGrammarSchema>;
export type LessonImportInput = z.infer<typeof lessonImportSchema>;

/** What `POST /api/lessons/:id/import` did. */
export interface LessonImportResult {
  /** Whether the lesson's title was set. */
  titleSet: boolean;
  /** Flagged words added to the lesson. */
  wordNotesAdded: number;
  /** Words skipped because the lesson already flags them. */
  wordNotesSkipped: string[];
  /** Words offered to the vocab queue that were queued. */
  vocabQueued: number;
  /** Words offered to the vocab queue that were skipped (blocked, or already queued/known). */
  vocabSkipped: string[];
  /** Homework items added to the lesson. */
  homeworkAdded: number;
  /** Homework skipped because the lesson already has an item with the same title. */
  homeworkSkipped: string[];
  /** Ids of the My Sentences created. */
  sentenceIds: string[];
  /** Sentences skipped because the lesson already has one with the same text. */
  sentencesSkipped: string[];
  /** Ids of the grammar points created (status `new`). */
  grammarPointIds: string[];
  /** Grammar titles skipped because a live point with the same title + nuance exists. */
  grammarSkipped: string[];
}

/* ── Duplicate detection (shared by the review dialog and the apply service) ──────────────────── */

/** Why a proposed item would be skipped, or null when it would be written. */
export type LessonImportDuplicate = string | null;

/** What the lesson and the app already hold, for spotting duplicates. */
export interface LessonImportContext {
  /** The lesson's current title. */
  title: string | null;
  /** The lesson's current flagged words. */
  wordNotes: readonly Pick<LessonWordNote, "word" | "reading">[];
  /** The titles of the lesson's current homework items. */
  homeworkTitles: readonly string[];
  /** The texts of the My Sentences already linked to the lesson. */
  sentenceTexts: readonly string[];
  /** Grammar points, to spot one that already exists. */
  grammarPoints: readonly Pick<GrammarPoint, "title" | "nuance" | "status">[];
}

/** Every proposed item with the reason it would be skipped (null = it would be written). */
export interface LessonImportPlan {
  /** The proposed title, or null when there is none or the lesson already has one. */
  title: string | null;
  words: { item: LessonImportWord; duplicate: LessonImportDuplicate }[];
  homework: { item: LessonImportHomework; duplicate: LessonImportDuplicate }[];
  sentences: { item: LessonImportSentence; duplicate: LessonImportDuplicate }[];
  grammar: { item: LessonImportGrammar; duplicate: LessonImportDuplicate }[];
}

const normText = (text: string) => text.replace(/\s+/g, "").trim();

/**
 * Mark which proposed items already exist. Duplicates inside the answer itself count too (the second
 * copy is the duplicate), so applying the whole plan never writes the same thing twice.
 */
export function planLessonImport(
  input: LessonImportInput,
  context: LessonImportContext,
): LessonImportPlan {
  const seenWords = context.wordNotes
    .filter(w => (w.word ?? "").trim() !== "")
    .map(w => ({
      term: w.word ?? "",
      reading: w.reading,
    }));
  const words = (input.words ?? []).map(item => {
    const ref = {
      term: item.word,
      reading: item.reading ?? null,
    };
    const duplicate = seenWords.some(seen => isSameWord(seen, ref))
      ? "Already flagged on this lesson"
      : null;
    seenWords.push(ref);
    return {
      item,
      duplicate,
    };
  });

  const seenHomework = new Set(context.homeworkTitles.map(t => normText(t).toLowerCase()));
  const homework = (input.homework ?? []).map(item => {
    const key = normText(item.title).toLowerCase();
    const duplicate = seenHomework.has(key) ? "Already in this lesson's homework" : null;
    seenHomework.add(key);
    return {
      item,
      duplicate,
    };
  });

  const seenSentences = new Set(context.sentenceTexts.map(normText));
  const sentences = (input.sentences ?? []).map(item => {
    const key = normText(item.text);
    const duplicate = seenSentences.has(key) ? "Already in this lesson's My Sentences" : null;
    seenSentences.add(key);
    return {
      item,
      duplicate,
    };
  });

  const seenGrammar: Pick<GrammarPoint, "title" | "nuance" | "status">[] = [
    ...context.grammarPoints,
  ];
  const grammar = (input.grammar ?? []).map(item => {
    const existing = findDuplicateGrammarPoint(seenGrammar, item);
    seenGrammar.push({
      title: item.title,
      nuance: item.nuance ?? null,
      status: "new",
    });
    return {
      item,
      duplicate: existing ? "A grammar point with this title and nuance exists" : null,
    };
  });

  const title = input.title?.trim() && !context.title?.trim() ? input.title.trim() : null;

  return {
    title,
    words,
    homework,
    sentences,
    grammar,
  };
}

/** The parsed LLM answer, or the reasons it couldn't be read. */
export type ParsedLessonImport =
  | { ok: true; data: LessonImportInput }
  | { ok: false; errors: string[] };

/**
 * Read an LLM's answer. Tolerates a code fence and a sentence before or after the JSON by parsing from
 * the first `{` to the last `}`, then validates against {@link lessonImportSchema}.
 */
export function parseLessonImport(text: string): ParsedLessonImport {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) {
    return {
      ok: false,
      errors: ["No JSON object found. Paste the LLM's whole answer."],
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${(err as Error).message}`],
    };
  }
  const result = lessonImportAnswerSchema.safeParse(raw);
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues
        .slice(0, 8)
        .map(issue => `${issue.path.join(".") || "(root)"}: ${issue.message}`),
    };
  }
  const data = result.data;
  const empty =
    !data.title &&
    !data.words?.length &&
    !data.homework?.length &&
    !data.sentences?.length &&
    !data.grammar?.length;
  if (empty) {
    return {
      ok: false,
      errors: ["The answer holds nothing to import."],
    };
  }
  return {
    ok: true,
    data,
  };
}
