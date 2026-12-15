/**
 * Shared "Lesson" domain types.
 *
 * A lesson records what happened in a tutoring session: a date, a single associated tutor, a running
 * log of listening notes (kana-capable, no timestamps), a flat list of word notes (borrowed from
 * Reading Sessions, but with every field optional), and links to the answer sheets worked through.
 * Consumed by both the Fastify API and the React client.
 */

import type { GoalResource } from "./learner-profile.js";
import type { WordNoteStatus } from "./reading-session.js";
import type { SessionXp, SessionXpInput } from "./session.js";

import { z } from "zod";

import { isoDateString, nonNegativeInt, objectJsonSchema } from "./json-schema.js";
import { LEARNING_AREAS } from "./question-sheet.js";

/**
 * One note logged while listening during a lesson. Unlike a listening-session entry there's no
 * timestamp — just the note and optional untranslated English context kept out of any kana conversion.
 */
export interface LessonListeningNote {
  /** Stable client-generated id (via `newId()`). */
  id: string;
  /** The note body. In kana-only entry mode this holds the converted kana. */
  text: string;
  /** Optional untranslated English context, kept as-is (never converted to kana). */
  context?: string | null;
}

/**
 * One word noted during a lesson. Every field is optional — sometimes only the meaning is known, or
 * only a reading to look up later — but a note is kept only if at least one of `word`, `reading`,
 * `meaning`, or `notes` is filled. `reading` is entered kana-only.
 */
export interface LessonWordNote {
  /** Stable client-generated id (via `newId()`). */
  id: string;
  /** The word/phrase, if known. */
  word: string | null;
  /** Optional reading/pronunciation, kana-only. */
  reading: string | null;
  /** Optional gloss / meaning. */
  meaning: string | null;
  /** Freeform notes about the word. */
  notes: string | null;
  /** Was the learner shaky on it, or did they not know it at all? */
  status: WordNoteStatus;
  /** Marker to add this to a flashcard list later; no vocab is auto-created. */
  flashcard: boolean;
  /**
   * ISO-8601 timestamp of when a flashcard was actually made from this note (marked by hand or
   * stamped by an export); null until then. Older rows without the field read as null.
   */
  flashcardMadeAt: string | null;
}

/**
 * One homework item set in a lesson ("Do the exercises on p. 42", "Write five sentences with ～ながら").
 * An item can be assigned to one or more Library resources, each optionally narrowed to some of its
 * sections (chapters, pages, exercises), using the same `{ resourceId, sectionIds }` shape study goals use.
 */
export interface LessonHomeworkItem {
  /** Stable client-generated id (via `newId()`). */
  id: string;
  /** What to do. */
  title: string;
  /** Optional details (instructions, due date, anything the tutor said); null if none. */
  notes: string | null;
  /** The resources (and sections within them) this item covers; empty when it isn't tied to one. */
  resources: GoalResource[];
  /** Whether the learner has finished it. */
  done: boolean;
}

/** A tutoring lesson. */
export interface Lesson extends SessionXp {
  id: string;
  /** Optional title; the UI falls back to a date-based label when absent. */
  title: string | null;
  /** The date the lesson took place, as "YYYY-MM-DD". */
  date: string;
  /** Target language, e.g. "Japanese". */
  language: string;
  /** The associated tutor's id, or null. */
  tutorId: string | null;
  /** General free-text notes (Markdown), shown above the listening notes; null if none. */
  notes: string | null;
  /** Notes logged while listening; null if none. */
  listeningNotes: LessonListeningNote[] | null;
  /** Words noted during the lesson; null if none. */
  wordNotes: LessonWordNote[] | null;
  /** Ids of answer sheets worked through in this lesson; null if none. */
  answerSheetIds: string[] | null;
  /** Homework set in this lesson, in order; null if none. */
  homework: LessonHomeworkItem[] | null;
  /** How long the tutoring session ran, in minutes; earns per-minute XP across several areas. 0 when unset. */
  durationMinutes: number;
  /** ISO-8601 timestamp of when the lesson was created. */
  createdAt: string;
  /** ISO-8601 timestamp of the last update. */
  updatedAt: string;
}

const listeningNoteSchema = z.object({
  id: z.string(),
  text: z.string(),
  context: z.string().nullable().optional(),
});

const wordNoteSchema = z.object({
  id: z.string(),
  word: z.string().nullable(),
  reading: z.string().nullable(),
  meaning: z.string().nullable(),
  notes: z.string().nullable(),
  status: z.enum(["shaky", "unknown"]),
  flashcard: z.boolean(),
  flashcardMadeAt: z.string().nullable().optional(),
});

const homeworkItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  notes: z.string().nullable().optional(),
  resources: z
    .array(
      z.object({
        resourceId: z.string().min(1),
        sectionIds: z.array(z.string()),
      }),
    )
    .optional(),
  done: z.boolean().optional(),
});

/** Payload for creating a lesson. Only `date` is required. */
export const createLessonSchema = z.object({
  /** The date the lesson took place, as "YYYY-MM-DD". */
  date: isoDateString(),
  language: z.string().optional(),
  title: z.string().nullable().optional(),
  tutorId: z.guid().nullable().optional(),
  notes: z.string().nullable().optional(),
  listeningNotes: z.array(listeningNoteSchema).nullable().optional(),
  wordNotes: z.array(wordNoteSchema).nullable().optional(),
  answerSheetIds: z.array(z.guid()).nullable().optional(),
  homework: z.array(homeworkItemSchema).nullable().optional(),
  durationMinutes: nonNegativeInt().optional(),
  learningArea: z.enum(LEARNING_AREAS).nullable().optional(),
  countsTowardXp: z.boolean().optional(),
});

/** JSON Schema (draft-07) for the create payload, used verbatim as the route body. */
export const createLessonJsonSchema = objectJsonSchema(createLessonSchema);

/**
 * `listeningNotes` and `wordNotes` are overridden rather than inferred: the route requires only the
 * core fields on an entry, while {@link LessonListeningNote} / {@link LessonWordNote} declare the
 * rest present-but-nullable. Inferring would loosen the stored type for every reader; narrowing the
 * schema would reject entries the API accepts today.
 *
 * `SessionXpInput` is still extended for the two XP fields so the shared session contract stays the
 * one declaration of what "how this counts" means.
 */
export type CreateLessonInput = Omit<
  z.infer<typeof createLessonSchema>,
  "listeningNotes" | "wordNotes" | "homework" | "learningArea" | "countsTowardXp"
> &
  SessionXpInput & {
    listeningNotes?: LessonListeningNote[] | null;
    wordNotes?: LessonWordNote[] | null;
    homework?: LessonHomeworkItem[] | null;
  };

/**
 * Normalize homework items as they're stored: trim text, drop items with no title, default the
 * optional fields, drop resource rows with no resource picked, and dedupe section ids. Shared by the
 * API (on write) and the editor (before autosave) so both agree on what gets kept.
 */
export function normalizeHomework(
  items: readonly CreateHomeworkItem[] | null | undefined,
): LessonHomeworkItem[] | null {
  const kept = (items ?? []).flatMap(item => {
    const title = item.title.trim();
    if (!title) return [];
    return [
      {
        id: item.id,
        title,
        notes: item.notes?.trim() || null,
        resources: (item.resources ?? [])
          .filter(r => r.resourceId.trim() !== "")
          .map(r => ({
            resourceId: r.resourceId,
            sectionIds: [...new Set(r.sectionIds)],
          })),
        done: item.done ?? false,
      },
    ];
  });
  return kept.length > 0 ? kept : null;
}

/** A homework item as a write accepts it: only `id` and `title` are required. */
export type CreateHomeworkItem = z.infer<typeof homeworkItemSchema>;

/** Payload for partially updating a lesson. */
export type UpdateLessonInput = Partial<CreateLessonInput>;
