/**
 * Apply a reviewed tutor-lesson import (see `types/src/lesson-import.ts`): the items the learner kept
 * in the review dialog become flagged words on the lesson, queued vocab, My Sentences linked to the
 * lesson, and `new` grammar points. Duplicates are skipped by the same `planLessonImport` the dialog
 * uses, so the counts it previews are the counts written.
 *
 * Writes go through each feature's own service (and so keep their rules: the vocab blocklist, the
 * grammar-point duplicate check). They are not one transaction: a failure part-way leaves the earlier
 * parts written, and a retry skips them as duplicates.
 */

import type {
  LessonHomeworkItem,
  LessonImportInput,
  LessonImportResult,
  LessonWordNote,
} from "@sentence-bank/types";

import { planLessonImport } from "@sentence-bank/types";

import { newId } from "@/lib/id";
import {
  createGrammarPoint,
  GrammarPointExistsError,
  listGrammarPoints,
} from "@/services/grammar-points";
import { getLesson, updateLesson } from "@/services/lessons";
import { createSentence, listSentences } from "@/services/sentences";
import { offerWords } from "@/services/vocab-queue";

const nonEmpty = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

/** Apply the import to the lesson; null when the lesson doesn't exist. */
export async function applyLessonImport(
  lessonId: string,
  input: LessonImportInput,
): Promise<LessonImportResult | null> {
  const lesson = await getLesson(lessonId);
  if (!lesson) return null;

  const [lessonSentences, grammarPoints] = await Promise.all([
    listSentences({
      lessonId,
    }),
    input.grammar?.length ? listGrammarPoints() : Promise.resolve([]),
  ]);
  const plan = planLessonImport(input, {
    title: lesson.title,
    wordNotes: lesson.wordNotes ?? [],
    homeworkTitles: (lesson.homework ?? []).map(h => h.title),
    sentenceTexts: lessonSentences.map(s => s.text),
    grammarPoints,
  });

  const result: LessonImportResult = {
    titleSet: false,
    wordNotesAdded: 0,
    wordNotesSkipped: [],
    vocabQueued: 0,
    vocabSkipped: [],
    homeworkAdded: 0,
    homeworkSkipped: [],
    sentenceIds: [],
    sentencesSkipped: [],
    grammarPointIds: [],
    grammarSkipped: [],
  };

  // Lesson fields: the title (only when it has none), the new flagged words and the new homework, in
  // one update.
  const newNotes: LessonWordNote[] = [];
  for (const { item, duplicate } of plan.words) {
    if (duplicate) {
      result.wordNotesSkipped.push(item.word);
      continue;
    }
    newNotes.push({
      id: newId(),
      word: item.word.trim(),
      reading: nonEmpty(item.reading),
      meaning: nonEmpty(item.meaning),
      notes: nonEmpty(item.notes),
      status: item.status ?? "unknown",
      flashcard: false,
      flashcardMadeAt: null,
    });
  }
  const newHomework: LessonHomeworkItem[] = [];
  for (const { item, duplicate } of plan.homework) {
    if (duplicate) {
      result.homeworkSkipped.push(item.title);
      continue;
    }
    // No resources: the LLM can't know Library ids, so the learner assigns them on the edit page.
    newHomework.push({
      id: newId(),
      title: item.title.trim(),
      notes: nonEmpty(item.notes),
      resources: [],
      done: false,
    });
  }
  if (plan.title || newNotes.length > 0 || newHomework.length > 0) {
    await updateLesson(lessonId, {
      ...(plan.title
        ? {
            title: plan.title,
          }
        : {}),
      ...(newNotes.length > 0
        ? {
            wordNotes: [...(lesson.wordNotes ?? []), ...newNotes],
          }
        : {}),
      ...(newHomework.length > 0
        ? {
            homework: [...(lesson.homework ?? []), ...newHomework],
          }
        : {}),
    });
    result.titleSet = Boolean(plan.title);
    result.wordNotesAdded = newNotes.length;
    result.homeworkAdded = newHomework.length;
  }

  // Vocab queue: every word marked `queue`, even one already flagged on the lesson — the queue has its
  // own duplicate and blocklist check.
  const toQueue = (input.words ?? []).filter(w => w.queue);
  if (toQueue.length > 0) {
    const offered = await offerWords(
      toQueue.map(w => ({
        term: w.word.trim(),
        reading: nonEmpty(w.reading),
        meaning: nonEmpty(w.meaning),
        language: lesson.language,
        notes: nonEmpty(w.notes),
      })),
    );
    result.vocabQueued = offered.created.length;
    result.vocabSkipped = offered.skipped.map(s => s.term);
  }

  for (const { item, duplicate } of plan.sentences) {
    if (duplicate) {
      result.sentencesSkipped.push(item.text);
      continue;
    }
    const correction = nonEmpty(item.correction);
    const created = await createSentence({
      kind: "mine",
      text: item.text.trim(),
      language: lesson.language,
      lessonId,
      translation: nonEmpty(item.translation),
      correction,
      needsCorrection: !correction,
      explanation: nonEmpty(item.explanation),
      actualMeaning: nonEmpty(item.actualMeaning),
    });
    result.sentenceIds.push(created.id);
  }

  for (const { item, duplicate } of plan.grammar) {
    if (duplicate) {
      result.grammarSkipped.push(item.title);
      continue;
    }
    try {
      const point = await createGrammarPoint({
        title: item.title.trim(),
        nuance: nonEmpty(item.nuance),
        summary: nonEmpty(item.summary),
        examples: item.examples ?? [],
        status: "new",
      });
      result.grammarPointIds.push(point.id);
    } catch (err) {
      if (!(err instanceof GrammarPointExistsError)) throw err;
      result.grammarSkipped.push(item.title);
    }
  }

  return result;
}
