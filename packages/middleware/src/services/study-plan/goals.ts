import type {
  GoalActivity,
  GoalGrammarPointRef,
  LearnerGoal,
  SetStudyGoalsInput,
} from "@sentence-bank/types";

import { randomUUID } from "node:crypto";

import { advanceGoals, normalizeGoalInput, unknownGrammarPointIds } from "@sentence-bank/types";

import { db } from "@/db";
import { grammarPoints } from "@/db/schema";
import { listAnswerSheets } from "@/services/answer-sheets";
import { listDrillSessions } from "@/services/drill-sessions";
import { listGrammarNotes } from "@/services/grammar-notes";
import { listListeningSessions } from "@/services/listening-sessions";
import { listQuestionSheets } from "@/services/question-sheets";
import { listReadingSessions } from "@/services/reading-sessions";
import { getLearnerProfile, setCompletedGoals, updateLearnerProfile } from "@/services/settings";
import { listShadowingSessions } from "@/services/shadowing-sessions";
import { localDateString } from "@/services/xp";

/**
 * Goals for the LLM study API: setting the ordered list, advancing the main goal, and gathering the
 * logged activity that the shared pure rules (`types/src/study-goals.ts`) turn into goal progress.
 */

/** A goals write the API refuses, with the status to send. */
export class StudyGoalsError extends Error {
  constructor(
    message: string,
    readonly statusCode: 400 | 409,
  ) {
    super(message);
  }
}

/** Every grammar point's id, title, status and tag: enough to resolve and match goals. */
export async function listGoalGrammarPoints(): Promise<GoalGrammarPointRef[]> {
  return db
    .select({
      id: grammarPoints.id,
      title: grammarPoints.title,
      status: grammarPoints.status,
      tagId: grammarPoints.tagId,
    })
    .from(grammarPoints);
}

/**
 * Everything logged that can move a goal forward, as {@link GoalActivity}: sessions on a bookmark
 * (reading, listening, shadowing, drills; their learner-entered `date`), answered exercises (the
 * attempt's last edit, tagged with the exercise's grammar tags and bookmark), and grammar-note edits.
 * Timestamps fall on the learning day of `tzOffsetMinutes` + `dayStartHour`.
 */
export async function loadGoalActivity(
  tzOffsetMinutes: number,
  dayStartHour: number,
): Promise<GoalActivity[]> {
  const dayOffset = tzOffsetMinutes + dayStartHour * 60;
  const dayOf = (iso: string) => localDateString(new Date(iso), dayOffset);
  const [reading, listening, shadowing, drills, sheets, attempts, notes] = await Promise.all([
    listReadingSessions(),
    listListeningSessions(),
    listShadowingSessions(),
    listDrillSessions(),
    listQuestionSheets(),
    listAnswerSheets(),
    listGrammarNotes(),
  ]);
  const sessions: GoalActivity[] = [
    ...reading.map(s => ({
      kind: "reading-session",
      ...s,
    })),
    ...listening.map(s => ({
      kind: "listening-session",
      ...s,
    })),
    ...shadowing.map(s => ({
      kind: "shadowing-session",
      ...s,
    })),
    ...drills.map(s => ({
      kind: "drill-session",
      ...s,
    })),
  ]
    .filter(s => s.bookmarkId)
    .map(s => ({
      day: s.date,
      kind: s.kind,
      bookmarkId: s.bookmarkId,
    }));
  const sheetsById = new Map(sheets.map(sheet => [sheet.id, sheet]));
  const answered: GoalActivity[] = attempts
    .filter(attempt => attempt.entries.some(entry => entry.value.trim() !== ""))
    .map(attempt => {
      const sheet = sheetsById.get(attempt.questionSheetId);
      return {
        day: dayOf(attempt.updatedAt),
        kind: "answer-sheet",
        bookmarkId: sheet?.bookmarkId ?? null,
        grammarTagIds: (sheet?.grammarTerms ?? []).map(term => term.id),
      };
    });
  const edited: GoalActivity[] = notes.map(note => ({
    day: dayOf(note.updatedAt),
    kind: "grammar-note",
    grammarPointId: note.id,
  }));
  return [...sessions, ...answered, ...edited];
}

/**
 * Replace the whole ordered goal list (first = main). Unknown grammar point ids are refused with a
 * 400 so the LLM can look them up again rather than saving dead references.
 */
export async function setStudyGoals(input: SetStudyGoalsInput): Promise<LearnerGoal[]> {
  const points = await listGoalGrammarPoints();
  const unknown = unknownGrammarPointIds(input.goals, new Set(points.map(p => p.id)));
  if (unknown.length > 0) {
    throw new StudyGoalsError(
      `Unknown grammar point ids: ${unknown.join(", ")}. Look them up with GET /api/grammar-points?q=.`,
      400,
    );
  }
  const goals = input.goals.map(goal => normalizeGoalInput(goal, randomUUID));
  const profile = await updateLearnerProfile({
    goals: goals.length > 0 ? goals : null,
  });
  return profile.goals;
}

/** Archive the main goal and promote the first sub goal. 409 when there is no goal to advance. */
export async function advanceStudyGoal(now = new Date()): Promise<LearnerGoal[]> {
  const profile = await getLearnerProfile();
  const next = advanceGoals(profile.goals, profile.completedGoals, now);
  if (!next.archived) throw new StudyGoalsError("There is no main goal to advance.", 409);
  await setCompletedGoals(next.completedGoals);
  const updated = await updateLearnerProfile({
    goals: next.goals.length > 0 ? next.goals : null,
  });
  return updated.goals;
}
