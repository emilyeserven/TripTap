/**
 * Answer-slot and completion logic for question sheets and their answer sheets: which slots a sheet has,
 * which are hidden for an attempt, whether an attempt is complete, and whether it meets the sheet's due
 * date. Pure, so the API (the LLM-facing daily options) and the client agree on what "done" means.
 */

import type { AnswerSheet, AnswerSheetEntry } from "./answer-sheet.js";
import type { QuestionSheet, QuestionSheetPart } from "./question-sheet.js";

import { questionAnswerChoices } from "./question-sheet.js";

/** One answerable cell of a question sheet: a stable `id` and a human label for the input. */
export interface QuestionSheetSlot {
  id: string;
  label: string;
  /**
   * The button-group options this slot answers with (from its question's answer type), or `null` for
   * free text. Every leaf slot of a question shares the question's options.
   */
  choices: string[] | null;
  /**
   * The leaf part's own question text as printed in the book ({@link QuestionSheetPart.text}), when it
   * has one. Absent for parts without text, whole-question slots (their prompt is the label), and grid
   * cells.
   */
  text?: string;
}

/**
 * Walk a part subtree, appending one slot per **leaf** part (a part with no sub-parts). A part that has
 * sub-parts is a heading, not a slot — only its leaf descendants are answerable. `base` is the label
 * built from the ancestors so far (question prompt + any parent part labels). `choices` is the owning
 * question's answer options (or null), inherited by every leaf slot.
 */
function collectPartSlots(
  base: string,
  parts: QuestionSheetPart[],
  choices: string[] | null,
  slots: QuestionSheetSlot[],
): void {
  for (const part of parts) {
    const label = `${base} — ${part.label}`;
    if (part.parts && part.parts.length > 0) {
      collectPartSlots(label, part.parts, choices, slots);
    } else {
      const text = part.text?.trim();
      slots.push({
        id: part.id,
        label,
        choices,
        ...(text
          ? {
              text,
            }
          : {}),
      });
    }
  }
}

/**
 * Flatten a question sheet into its answerable slots, in display order. This is the single source of
 * truth shared by the answer form (which renders one input per slot) and the read-only views.
 *
 * - `list` layout: a question with no parts is one slot (`id = q.id`); otherwise each **leaf** part is
 *   its own slot (`id = part.id`), labelled with the question prompt plus the chain of part labels. A
 *   part that has sub-parts is a heading, not a slot.
 * - `grid` layout: each row × column is a slot (`id = ` + "`${row.id}:${colIndex}`"), labelled with
 *   the row label and column heading.
 */
export function questionSheetSlots(qs: QuestionSheet): QuestionSheetSlot[] {
  if (qs.layout === "grid") {
    const grid = qs.grid;
    if (!grid) return [];
    const slots: QuestionSheetSlot[] = [];
    for (const row of grid.rows) {
      grid.columns.forEach((column, colIndex) => {
        slots.push({
          id: `${row.id}:${colIndex}`,
          label: `${row.label} · ${column}`,
          choices: null,
        });
      });
    }
    return slots;
  }

  const slots: QuestionSheetSlot[] = [];
  // Positional labels start at the sheet's configured first number (default 1), so a section that
  // begins at "Question 8" numbers its blank slots 8, 9, 10…
  const firstNumber = qs.firstQuestionNumber ?? 1;
  qs.questions.forEach((question, index) => {
    // Blank prompts (e.g. from the "quick fill" count shortcut) fall back to a positional label.
    const base = question.prompt.trim() || `Question ${firstNumber + index}`;
    const choices = questionAnswerChoices(question);
    if (question.parts && question.parts.length > 0) {
      collectPartSlots(base, question.parts, choices, slots);
    } else {
      slots.push({
        id: question.id,
        label: base,
        choices,
      });
    }
  });
  return slots;
}

/** One leaf answer slot of a single question, labelled by its chain of part labels (no prompt). */
export interface QuestionLeafSlot {
  id: string;
  /** The part-label chain, e.g. "(1) — (i)"; empty for a question with no parts (its own slot). */
  label: string;
  /** The leaf part's printed question text, when recorded. */
  text?: string;
}

/**
 * The leaf answer slots of one question, in order, each labelled by the chain of its part labels —
 * **without** the question prompt, which callers render separately. A question with no parts is a
 * single slot (`id = question.id`, empty label). Nested parts recurse to their leaves, so a sub-sub
 * part like (1) → (i) yields the label "(1) — (i)". A part that has sub-parts is a heading, not a slot.
 */
export function questionLeafSlots(
  question: QuestionSheet["questions"][number],
): QuestionLeafSlot[] {
  const parts = question.parts ?? [];
  if (parts.length === 0)
    return [
      {
        id: question.id,
        label: "",
      },
    ];
  const out: QuestionLeafSlot[] = [];
  const walk = (nodes: QuestionSheetPart[], prefix: string): void => {
    for (const node of nodes) {
      const label = prefix ? `${prefix} — ${node.label}` : node.label;
      const kids = node.parts ?? [];
      const text = node.text?.trim();
      if (kids.length > 0) walk(kids, label);
      else
        out.push({
          id: node.id,
          label,
          ...(text
            ? {
                text,
              }
            : {}),
        });
    }
  };
  walk(parts, "");
  return out;
}

/** Leaf slot ids belonging to one top-level question (the question itself, or its leaf parts). */
function questionSlotIds(question: QuestionSheet["questions"][number]): string[] {
  return questionLeafSlots(question).map(s => s.id);
}

/** One selectable "part" of a question sheet — a top-level question. Empty for grid layout. */
export interface QuestionSheetPartRef {
  id: string;
  label: string;
}

/** A part with the answer-slot ids it owns — the source of truth for parts. Grid = one "grid" part. */
export interface QuestionSheetPartSlots extends QuestionSheetPartRef {
  slotIds: string[];
}

/** The synthetic part id for a flat list sheet collapsed to a single whole-sheet part. */
export const FLAT_SHEET_PART_ID = "all";

/**
 * Every part of a sheet with its slot ids. Grid layout reports a single `"grid"` part.
 *
 * A list sheet whose top-level questions **all lack sub-parts** isn't meaningfully divided into parts —
 * each question is a single answer slot, so treating each as its own part would just fragment a plain
 * list (noisy per-question "Part 1 / Part 2…" grading, progress, and hide toggles). Such a sheet
 * collapses to one whole-sheet part, and the part breakdowns (which hide below two parts) fall away.
 * Per-question parts are kept only once at least one question has sub-parts to group.
 */
export function questionSheetPartSlots(qs: QuestionSheet): QuestionSheetPartSlots[] {
  if (qs.layout === "grid") {
    return [
      {
        id: "grid",
        label: "Grid",
        slotIds: questionSheetSlots(qs).map(s => s.id),
      },
    ];
  }
  const firstNumber = qs.firstQuestionNumber ?? 1;
  const perQuestion = qs.questions.map((q, i) => ({
    id: q.id,
    label: q.prompt.trim() || `Question ${firstNumber + i}`,
    slotIds: questionSlotIds(q),
  }));
  const hasSubparts = qs.questions.some(q => (q.parts?.length ?? 0) > 0);
  if (perQuestion.length > 0 && !hasSubparts) {
    return [
      {
        id: FLAT_SHEET_PART_ID,
        label: "All questions",
        slotIds: perQuestion.flatMap(p => p.slotIds),
      },
    ];
  }
  return perQuestion;
}

/** The set of answer-slot ids belonging to the attempt's hidden parts (empty when nothing is hidden). */
export function hiddenSlotIds(qs: QuestionSheet, as: AnswerSheet): Set<string> {
  const hiddenParts = new Set(as.hiddenPartIds ?? []);
  const ids = new Set<string>();
  if (hiddenParts.size === 0) return ids;
  for (const part of questionSheetPartSlots(qs)) {
    if (hiddenParts.has(part.id)) for (const id of part.slotIds) ids.add(id);
  }
  return ids;
}

/** The slots of `qs` still in play for `as` — every slot minus those in hidden parts. */
export function visibleSlots(qs: QuestionSheet, as: AnswerSheet): QuestionSheetSlot[] {
  const hidden = hiddenSlotIds(qs, as);
  const slots = questionSheetSlots(qs);
  return hidden.size === 0 ? slots : slots.filter(s => !hidden.has(s.id));
}

/**
 * True when every answerable slot of `qs` still in play for `as` has a non-empty answer. Slots in
 * hidden parts don't count (they're not part of this attempt). A sheet with no in-play slots is never
 * "complete" (there is nothing to fill in).
 */
export function isAnswerSheetComplete(qs: QuestionSheet, as: AnswerSheet): boolean {
  const slots = visibleSlots(qs, as);
  if (slots.length === 0) return false;
  const byId = new Map(as.entries.map(e => [e.slotId, e] as const));
  return slots.every(s => (byId.get(s.id)?.value.trim().length ?? 0) > 0);
}

/** The UTC calendar day of an ISO timestamp, as an epoch-ms at midnight (for day-granular comparisons). */
function utcDay(iso: string): number {
  const d = new Date(iso);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/**
 * True when this attempt meets the question sheet's due date: every slot is filled in and the attempt's
 * assigned date falls on or between the day the question sheet was created and its due date (both
 * inclusive). A question sheet with no due date, or an attempt with no assigned date, is never met.
 * Compared at day granularity so an attempt dated the same day the sheet was created still counts.
 */
export function answerSheetMeetsDueDate(qs: QuestionSheet, as: AnswerSheet): boolean {
  if (!qs.dueDate || !as.date) return false;
  if (!isAnswerSheetComplete(qs, as)) return false;
  const answered = utcDay(as.date);
  return answered >= utcDay(qs.createdAt) && answered <= utcDay(qs.dueDate);
}

/** True when any of the given attempts meets the question sheet's due date. */
export function dueDateMet(qs: QuestionSheet, answerSheets: AnswerSheet[]): boolean {
  return answerSheets.some(as => answerSheetMeetsDueDate(qs, as));
}

/** A blank entry for one slot, ready to be filled by the review actions. */
export function emptyAnswerEntry(slotId: string): AnswerSheetEntry {
  return {
    slotId,
    value: "",
    correct: null,
    correction: null,
    reasoning: null,
    intendedMeaning: null,
    actualMeaning: null,
    marks: null,
  };
}
