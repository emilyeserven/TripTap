import type { AnswerSheet, AnswerSheetEntry, AnswerStudyQuestionInput } from "@sentence-bank/types";

import { entriesWithAnswer, questionSheetSlots, workingAnswerSheet } from "@sentence-bank/types";

import { createAnswerSheet, listAnswerSheets, updateAnswerSheet } from "@/services/answer-sheets";
import { getQuestionSheet } from "@/services/question-sheets";

/** The sheet or slot named in an answer doesn't exist (404), or the sheet is already finished (409). */
export class StudyAnswerError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "StudyAnswerError";
  }
}

/** Merge the LLM's feedback into the answered entry as its correction (the usual review fields). */
export function withFeedback(
  entries: AnswerSheetEntry[],
  slotId: string,
  feedback: AnswerStudyQuestionInput["feedback"],
): AnswerSheetEntry[] {
  if (!feedback) return entries;
  return entries.map(entry =>
    entry.slotId === slotId
      ? {
          ...entry,
          correct: feedback.correct,
          correction: feedback.correction ?? entry.correction,
          reasoning: feedback.reasoning ?? entry.reasoning,
          intendedMeaning: feedback.intendedMeaning ?? entry.intendedMeaning,
          actualMeaning: feedback.actualMeaning ?? entry.actualMeaning,
        }
      : entry,
  );
}

/**
 * Save one answer (the Question of the Day, or any slot of a sheet) into the sheet's working attempt
 * — the same attempt the Today page's card writes to — starting a dated attempt when there is none.
 * `date` is the caller's calendar day (YYYY-MM-DD).
 */
export async function answerStudyQuestion(
  input: AnswerStudyQuestionInput,
  date: string,
): Promise<AnswerSheet> {
  const sheet = await getQuestionSheet(input.questionSheetId);
  if (!sheet) throw new StudyAnswerError("Question sheet not found", 404);
  if (!questionSheetSlots(sheet).some(slot => slot.id === input.slotId)) {
    throw new StudyAnswerError(`Slot ${input.slotId} is not on this sheet`, 404);
  }
  const attempt = workingAnswerSheet(
    sheet,
    await listAnswerSheets({
      questionSheetId: sheet.id,
    }),
  );
  if (attempt === undefined)
    throw new StudyAnswerError("This sheet already has a complete attempt", 409);

  const entries = withFeedback(
    entriesWithAnswer(sheet, attempt?.entries ?? [], input.slotId, input.value.trim()),
    input.slotId,
    input.feedback,
  );
  const dayIso = `${date}T00:00:00.000Z`;
  if (attempt) {
    const saved = await updateAnswerSheet(attempt.id, {
      entries,
      ...(attempt.date
        ? {}
        : {
            date: dayIso,
          }),
    });
    if (!saved) throw new StudyAnswerError("Answer sheet not found", 404);
    return saved;
  }
  return createAnswerSheet({
    questionSheetId: sheet.id,
    title: sheet.title,
    date: dayIso,
    entries,
  });
}

/** `GET /api/study/sheets/:id/slots`: every answerable slot, with the working attempt's answer. */
export interface StudySheetSlots {
  questionSheetId: string;
  title: string;
  /** The attempt answers go into; null when the first answer will start one. */
  answerSheetId: string | null;
  /** True when the sheet already has a complete attempt (answering then returns 409). */
  complete: boolean;
  slots: {
    id: string;
    label: string;
    text: string | null;
    choices: string[] | null;
    answer: string | null;
  }[];
}

/** The slots of one sheet, for walking through it from the chat. 404 when the sheet doesn't exist. */
export async function getStudySheetSlots(id: string): Promise<StudySheetSlots> {
  const sheet = await getQuestionSheet(id);
  if (!sheet) throw new StudyAnswerError("Question sheet not found", 404);
  const attempt = workingAnswerSheet(
    sheet,
    await listAnswerSheets({
      questionSheetId: sheet.id,
    }),
  );
  const answers = new Map((attempt?.entries ?? []).map(entry => [entry.slotId, entry.value]));
  return {
    questionSheetId: sheet.id,
    title: sheet.title,
    answerSheetId: attempt?.id ?? null,
    complete: attempt === undefined,
    slots: questionSheetSlots(sheet).map(slot => ({
      id: slot.id,
      label: slot.label,
      text: slot.text ?? null,
      choices: slot.choices,
      answer: answers.get(slot.id)?.trim() || null,
    })),
  };
}
