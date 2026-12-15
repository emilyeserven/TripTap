import type { Lesson, LessonImportInput, LessonImportPlan } from "@sentence-bank/types";

import promptMd from "@/content/lesson-import-prompt.md?raw";

/** True when the lesson has anything for the prompt to read. */
export function lessonHasNotes(lesson: Pick<Lesson, "notes" | "listeningNotes">): boolean {
  return (
    Boolean(lesson.notes?.trim()) || (lesson.listeningNotes ?? []).some(n => n.text.trim() !== "")
  );
}

/**
 * The text to give an LLM: the prompt (minus the file's own how-to header, which is addressed to
 * whoever opens the file, not the model) followed by the lesson as JSON.
 */
export function buildLessonImportPrompt(lesson: Lesson, tutorName: string | null): string {
  const marker = "\n---\n";
  const at = promptMd.indexOf(marker);
  const prompt = (at === -1 ? promptMd : promptMd.slice(at + marker.length)).trim();
  const data = {
    title: lesson.title,
    date: lesson.date,
    tutor: tutorName,
    notes: lesson.notes ?? "",
    listeningNotes: (lesson.listeningNotes ?? [])
      .filter(n => n.text.trim() !== "")
      .map(n =>
        n.context?.trim()
          ? {
              text: n.text,
              context: n.context,
            }
          : {
              text: n.text,
            },
      ),
    alreadyFlagged: (lesson.wordNotes ?? [])
      .map(w => w.word?.trim() || w.reading?.trim() || "")
      .filter(Boolean),
    existingHomework: (lesson.homework ?? []).map(h => h.title),
  };
  return `${prompt}\n\n${JSON.stringify(data, null, 2)}\n`;
}

/** What the learner kept in the review dialog. Keys are each list's indices in the plan. */
export interface LessonImportSelection {
  title: boolean;
  words: Set<number>;
  /** Words to also offer to the vocab queue (a subset of `words` is applied). */
  queue: Set<number>;
  homework: Set<number>;
  sentences: Set<number>;
  grammar: Set<number>;
}

/** The starting selection: everything that isn't a duplicate, queueing what the LLM suggested. */
export function initialSelection(plan: LessonImportPlan): LessonImportSelection {
  const fresh = (rows: { duplicate: string | null }[]) =>
    new Set(rows.flatMap((row, i) => (row.duplicate ? [] : [i])));
  return {
    title: plan.title !== null,
    words: fresh(plan.words),
    queue: new Set(plan.words.flatMap((row, i) => (row.item.queue ? [i] : []))),
    homework: fresh(plan.homework),
    sentences: fresh(plan.sentences),
    grammar: fresh(plan.grammar),
  };
}

/** The import body for the kept items. `queue` is set only on kept words. */
export function selectionToInput(
  plan: LessonImportPlan,
  selection: LessonImportSelection,
): LessonImportInput {
  const kept = <T>(rows: { item: T }[], picked: Set<number>) =>
    rows.flatMap((row, i) => (picked.has(i) ? [row.item] : []));
  return {
    ...(selection.title && plan.title
      ? {
          title: plan.title,
        }
      : {}),
    words: plan.words.flatMap((row, i) =>
      selection.words.has(i)
        ? [
            {
              ...row.item,
              queue: selection.queue.has(i),
            },
          ]
        : [],
    ),
    homework: kept(plan.homework, selection.homework),
    sentences: kept(plan.sentences, selection.sentences),
    grammar: kept(plan.grammar, selection.grammar),
  };
}

/** How many items a selection would write. */
export function selectionCount(selection: LessonImportSelection): number {
  return (
    (selection.title ? 1 : 0) +
    selection.words.size +
    selection.homework.size +
    selection.sentences.size +
    selection.grammar.size
  );
}
