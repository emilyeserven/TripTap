/**
 * Shared "Drill Buddy" domain types.
 *
 * A drill session is a mistake-logging journal: the learner drills elsewhere (with a tutor, on
 * renshuu, in a textbook) and records here each thing they got wrong, optionally the correct answer,
 * and a reflection on *why*. Each mistake is tagged with reusable, user-defined reasons organized as
 * Category → Subcategory → Reason (the {@link DrillReasonCategory} taxonomy), so mistakes can be
 * aggregated into statistics over time. Consumed by both the Fastify API and the React client.
 */

import type { LearningArea } from "./question-sheet.js";
import type { BookmarkRef } from "./session.js";

import { z } from "zod";

import { isoDateString, nonNegativeInt, objectJsonSchema } from "./json-schema.js";
import { bookmarkRefWriteFields, learningAreaField } from "./session.js";

/* ── Drill type ───────────────────────────────────────────────────────────────────────────────── */

/**
 * The format of the questions drilled this session. Drives the per-question XP rate: multiple-choice
 * questions are easier and worth less than fill-in-the-blank ones. A session is a single type; log a
 * mixed session as two. Legacy sessions have no type (`null`) and score at the fill-in-the-blank rate.
 */
export type DrillType = "multiple-choice" | "fill-in-the-blank";

/** The drill types, for iterating in schemas/pickers. */
export const DRILL_TYPES = ["multiple-choice", "fill-in-the-blank"] as const;

/* ── Reason taxonomy ──────────────────────────────────────────────────────────────────────────── */

/** One user-defined reason (the leaf of the taxonomy), e.g. "Wrong tense". */
export interface DrillReason {
  /** Client-generated id (via `newId()`), stable so statistics can reference it. */
  id: string;
  name: string;
}

/** A subcategory grouping reasons within a {@link DrillReasonCategory}, e.g. "Verb conjugation". */
export interface DrillSubcategory {
  /** Client-generated id (via `newId()`). */
  id: string;
  name: string;
  reasons: DrillReason[];
}

/** A top-level mistake-reason category, e.g. "Grammar". One DB row; subcategories are nested jsonb. */
export interface DrillReasonCategory {
  id: string;
  name: string;
  subcategories: DrillSubcategory[] | null;
  /** Reasons attached directly to the category, with no subcategory. */
  reasons: DrillReason[] | null;
  /** ISO-8601 timestamp of when the category was added. */
  createdAt: string;
  /** ISO-8601 timestamp of the last update. */
  updatedAt: string;
}

/** Payload for creating a reason category. Only `name` is required. */
const drillReasonSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export const createDrillReasonCategorySchema = z.object({
  name: z.string().min(1),
  subcategories: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        reasons: z.array(drillReasonSchema),
      }),
    )
    .nullable()
    .optional(),
  reasons: z.array(drillReasonSchema).nullable().optional(),
});

/** JSON Schema (draft-07) for the create payload, used verbatim as the route body. */
export const createDrillReasonCategoryJsonSchema = objectJsonSchema(
  createDrillReasonCategorySchema,
);

export type CreateDrillReasonCategoryInput = z.infer<typeof createDrillReasonCategorySchema>;

/** Payload for partially updating a reason category. */
export type UpdateDrillReasonCategoryInput = Partial<CreateDrillReasonCategoryInput>;

/* ── Drill sessions ───────────────────────────────────────────────────────────────────────────── */

/**
 * A reference from a mistake into the reason taxonomy. `categoryId` is always present; `subcategoryId`
 * and `reasonId` are optional so a mistake can be classified at any depth. Resolved against the live
 * taxonomy at display/stats time; ids that no longer resolve are shown as "(deleted reason)".
 */
export interface DrillMistakeReasonRef {
  categoryId: string;
  subcategoryId?: string | null;
  reasonId?: string | null;
}

/** One thing the learner got wrong during a drill session. */
export interface DrillMistake {
  /** Client-generated id (via `newId()`). */
  id: string;
  /** The question or prompt that was asked. */
  question?: string | null;
  /** A separate cue/hint that accompanied the question (e.g. the stimulus word or a prompt image note). */
  cue?: string | null;
  /** What they got wrong — the answer they gave. Kept only when non-empty. */
  prompt: string;
  /** The correct answer, when known. */
  correctAnswer?: string | null;
  /** Free-text reflection on *why* it was missed (lazy? tense/conjugation? …). */
  reflection?: string | null;
  /** Reasons this mistake is tagged with; see {@link DrillMistakeReasonRef}. */
  reasons: DrillMistakeReasonRef[];
}

/** A logged drill session: a date, optional title/notes, and the list of mistakes made. */
export interface DrillSession extends BookmarkRef {
  id: string;
  /** ISO date (YYYY-MM-DD) the drilling happened. */
  date: string;
  title: string | null;
  notes: string | null;
  mistakes: DrillMistake[] | null;
  /** Number of questions attempted this session. XP per question depends on {@link type}. */
  questions: number;
  /** Question format; sets the per-question XP rate. null (legacy) scores as fill-in-the-blank. */
  type: DrillType | null;
  /** The learning area this session's XP counts toward; null falls back to Grammar. */
  learningArea: LearningArea | null;
  /** ISO-8601 timestamp of when the session was added. */
  createdAt: string;
  /** ISO-8601 timestamp of the last update. */
  updatedAt: string;
}

/**
 * One reason tag on a mistake, as a route body accepts it. Drill sessions and My Sentences both
 * store these, and both routes carried a verbatim copy of the shape.
 */
export const drillMistakeReasonRefSchema = z.object({
  categoryId: z.string(),
  subcategoryId: z.string().nullable().optional(),
  reasonId: z.string().nullable().optional(),
});

const mistakeSchema = z.object({
  id: z.string(),
  question: z.string().nullable().optional(),
  cue: z.string().nullable().optional(),
  prompt: z.string(),
  correctAnswer: z.string().nullable().optional(),
  reflection: z.string().nullable().optional(),
  reasons: z.array(drillMistakeReasonRefSchema),
});

/** Payload for creating a drill session. Only `date` is required. */
export const createDrillSessionSchema = z.object({
  /** ISO date (YYYY-MM-DD) the drilling happened. */
  date: isoDateString(),
  title: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  mistakes: z.array(mistakeSchema).nullable().optional(),
  questions: nonNegativeInt().optional(),
  type: z.enum(DRILL_TYPES).nullable().optional(),
  learningArea: learningAreaField(),
  ...bookmarkRefWriteFields,
});

/** JSON Schema (draft-07) for the create payload, used verbatim as the route body. */
export const createDrillSessionJsonSchema = objectJsonSchema(createDrillSessionSchema);

/** Payload for creating a drill session — see {@link bookmarkRefWriteFields} on the `Omit`. */
export type CreateDrillSessionInput = Omit<
  z.infer<typeof createDrillSessionSchema>,
  keyof BookmarkRef
> &
  Partial<BookmarkRef>;

/** Payload for partially updating a drill session. */
export type UpdateDrillSessionInput = Partial<CreateDrillSessionInput>;
