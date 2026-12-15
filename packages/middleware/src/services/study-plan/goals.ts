import type {
  GoalActivity,
  GoalGrammarPointRef,
  LearnerGoal,
  SentenceTermRef,
  SetStudyGoalsInput,
  XpDayAreas,
} from "@sentence-bank/types";

import { randomUUID } from "node:crypto";

import { advanceGoals, normalizeGoalInput, unknownGrammarPointIds } from "@sentence-bank/types";

import { db } from "@/db";
import { grammarPoints } from "@/db/schema";
import { listAnswerSheets } from "@/services/answer-sheets";
import { listDialogues } from "@/services/dialogues";
import { listDrillSessions } from "@/services/drill-sessions";
import { listGrammarNotes } from "@/services/grammar-notes";
import { listListeningSessions } from "@/services/listening-sessions";
import { listQuestionSheets } from "@/services/question-sheets";
import { listReadingSessions } from "@/services/reading-sessions";
import { listSentences } from "@/services/sentences";
import { getLearnerProfile, setCompletedGoals, updateLearnerProfile } from "@/services/settings";
import { listShadowingSessions } from "@/services/shadowing-sessions";
import { listWritings } from "@/services/writings";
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

/** Ids of the terms a row is tagged with; goals match them against their grammar points' tags. */
function termIds(...lists: (SentenceTermRef[] | null | undefined)[]): string[] {
  return lists.flatMap(list => (list ?? []).map(term => term.id));
}

/**
 * Everything logged that can move a goal forward, as {@link GoalActivity}:
 * - sessions and dialogues on a bookmark (reading, listening, shadowing, drills, dialogues; their
 *   learner-entered `date` and section), plus reading sessions whose lines are grammar-tagged;
 * - answered exercises (tagged with the exercise's grammar tags and bookmark) on the attempt's own
 *   day (its `date`, else when it was started) and on the day it was last edited;
 * - grammar-note edits;
 * - mine and practice sentences and writings tagged with a grammar term (the day written, plus each
 *   practice pass's day);
 * - XP per learning area per day (`dailyAreas`), which only area-only goals read.
 * Timestamps fall on the learning day of `tzOffsetMinutes` + `dayStartHour`.
 */
export async function loadGoalActivity(
  tzOffsetMinutes: number,
  dayStartHour: number,
  dailyAreas: XpDayAreas[] = [],
): Promise<GoalActivity[]> {
  const dayOffset = tzOffsetMinutes + dayStartHour * 60;
  const dayOf = (iso: string) => localDateString(new Date(iso), dayOffset);
  const [
    reading,
    listening,
    shadowing,
    drills,
    dialogues,
    sheets,
    attempts,
    notes,
    sentences,
    writings,
  ] = await Promise.all([
    listReadingSessions(),
    listListeningSessions(),
    listShadowingSessions(),
    listDrillSessions(),
    listDialogues(),
    listQuestionSheets(),
    listAnswerSheets(),
    listGrammarNotes(),
    listSentences({
      kinds: ["mine", "practice"],
    }),
    listWritings(),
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
    ...dialogues.map(s => ({
      kind: "dialogue",
      ...s,
    })),
  ]
    .filter(s => s.bookmarkId)
    .map(s => ({
      day: s.date,
      kind: s.kind,
      bookmarkId: s.bookmarkId,
      sectionId: s.section?.id ?? null,
    }));
  const readingGrammar: GoalActivity[] = reading
    .map(s => ({
      day: s.date,
      kind: "reading-session",
      grammarTagIds: termIds(...(s.lines ?? []).map(line => line.grammarTerms)),
    }))
    .filter(a => a.grammarTagIds.length > 0);
  const sheetsById = new Map(sheets.map(sheet => [sheet.id, sheet]));
  const answered: GoalActivity[] = attempts
    .filter(attempt => attempt.entries.some(entry => entry.value.trim() !== ""))
    .flatMap(attempt => {
      const sheet = sheetsById.get(attempt.questionSheetId);
      const startedOn = attempt.date ? attempt.date.slice(0, 10) : dayOf(attempt.createdAt);
      return [...new Set([startedOn, dayOf(attempt.updatedAt)])].map(day => ({
        day,
        kind: "answer-sheet",
        bookmarkId: sheet?.bookmarkId ?? null,
        grammarTagIds: termIds(sheet?.grammarTerms),
      }));
    });
  const edited: GoalActivity[] = notes.map(note => ({
    day: dayOf(note.updatedAt),
    kind: "grammar-note",
    grammarPointId: note.id,
  }));
  const written: GoalActivity[] = [
    ...sentences.flatMap(sentence => {
      const grammarTagIds = termIds(sentence.terms);
      if (grammarTagIds.length === 0) return [];
      const passDays = Object.values(sentence.passes ?? {})
        .filter((done): done is string => typeof done === "string")
        .map(dayOf);
      return [...new Set([dayOf(sentence.createdAt), ...passDays])].map(day => ({
        day,
        kind: `${sentence.kind}-sentence`,
        grammarTagIds,
      }));
    }),
    ...writings
      .map(writing => ({
        day: writing.date,
        kind: "writing",
        grammarTagIds: termIds(writing.terms),
      }))
      .filter(a => a.grammarTagIds.length > 0),
  ];
  const xp: GoalActivity[] = dailyAreas
    .map(day => ({
      day: day.date,
      kind: "xp",
      learningAreas: day.areas.filter(a => a.xp > 0).map(a => a.area),
    }))
    .filter(a => a.learningAreas.length > 0);
  return [...sessions, ...readingGrammar, ...answered, ...edited, ...written, ...xp];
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
