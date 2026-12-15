/**
 * Goals for the LLM-facing study API: one main goal plus up to two sub goals (`profile.goals`, first is
 * main), each pointing at grammar points and bookmark resources. This module holds the pure rules the
 * API and the Today page share: what counts as progress on a goal on a given day, the streak of days
 * with progress on the main goal (5 in a row is the "time to move on?" signal), and how advancing
 * archives the main goal and promotes the next.
 *
 * Frontend analogy: these are reducers and selectors. The middleware gathers the raw activity (like a
 * query's data), and these functions derive the streak (like a `useMemo` over it), so the server and a
 * component can never disagree.
 */

import type { CompletedLearnerGoal, GoalResource, LearnerGoal } from "./learner-profile.js";
import type { LearningArea } from "./question-sheet.js";

import { MAX_COMPLETED_GOALS } from "./learner-profile.js";

/** Days in a row of progress on the main goal at which the API suggests moving on. */
export const GOAL_STREAK_DAYS = 5;

/**
 * One logged action, reduced to what decides whether it moved a goal forward. `day` is the learning
 * day it counts for (YYYY-MM-DD, local, honouring the day-start hour).
 */
export interface GoalActivity {
  day: string;
  /** What kind of thing was logged, for display/debugging (`reading-session`, `answer-sheet`, …). */
  kind: string;
  /** The bookmark it was done on, when any. */
  bookmarkId?: string | null;
  /**
   * The bookmark section it focused on, when it named one. A goal resource narrowed to some sections
   * only counts work on those sections; work on the whole bookmark (no section) still counts.
   */
  sectionId?: string | null;
  /** Grammar-channel tag ids it is tagged with (an exercise's grammar terms). */
  grammarTagIds?: string[];
  /** The grammar point it edited (a grammar note's id is its point's id). */
  grammarPointId?: string | null;
  /**
   * Learning areas XP was earned in that day. Only matches a goal with no grammar points and no
   * resources (an area-only goal), which would otherwise never show progress.
   */
  learningAreas?: LearningArea[];
}

/** The fields of a grammar point the goal rules read. */
export interface GoalGrammarPointRef {
  id: string;
  title: string;
  status: string;
  /** The grammar-channel tag the point is linked to, if any. */
  tagId: string | null;
}

/** True when the activity moved this goal forward. */
export function activityAdvancesGoal(
  goal: Pick<LearnerGoal, "grammarPointIds" | "resources" | "learningAreas">,
  pointsById: Map<string, GoalGrammarPointRef>,
  activity: GoalActivity,
): boolean {
  if (activity.bookmarkId && goal.resources.some(r => resourceCovers(r, activity))) return true;
  if (activity.grammarPointId && goal.grammarPointIds.includes(activity.grammarPointId))
    return true;
  if (activity.grammarTagIds?.length) {
    const goalTags = new Set(
      goal.grammarPointIds
        .map(id => pointsById.get(id)?.tagId)
        .filter((tag): tag is string => Boolean(tag)),
    );
    if (activity.grammarTagIds.some(tag => goalTags.has(tag))) return true;
  }
  if (activity.learningAreas?.length && isAreaOnlyGoal(goal)) {
    return activity.learningAreas.some(area => goal.learningAreas.includes(area));
  }
  return false;
}

/** Whether work on a bookmark (and maybe one of its sections) falls inside this goal resource. */
function resourceCovers(resource: GoalResource, activity: GoalActivity): boolean {
  if (resource.resourceId !== activity.bookmarkId) return false;
  if (resource.sectionIds.length === 0 || !activity.sectionId) return true;
  return resource.sectionIds.includes(activity.sectionId);
}

/** A goal that names learning areas but no grammar points or resources: XP in those areas is its progress. */
export function isAreaOnlyGoal(
  goal: Pick<LearnerGoal, "grammarPointIds" | "resources" | "learningAreas">,
): boolean {
  return (
    goal.grammarPointIds.length === 0 &&
    goal.resources.length === 0 &&
    goal.learningAreas.length > 0
  );
}

/** Every learning day with progress on the goal. */
export function goalProgressDays(
  goal: Pick<LearnerGoal, "grammarPointIds" | "resources" | "learningAreas">,
  points: GoalGrammarPointRef[],
  activity: GoalActivity[],
): Set<string> {
  const pointsById = new Map(points.map(p => [p.id, p]));
  return new Set(activity.filter(a => activityAdvancesGoal(goal, pointsById, a)).map(a => a.day));
}

/** `day` (YYYY-MM-DD) moved by `delta` calendar days. */
export function shiftDay(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/**
 * Consecutive days with progress, ending today. A day without progress *yet* today doesn't break the
 * streak: it then counts back from yesterday.
 */
export function goalStreakDays(days: Set<string>, today: string): number {
  let day = days.has(today) ? today : shiftDay(today, -1);
  let streak = 0;
  while (days.has(day)) {
    streak++;
    day = shiftDay(day, -1);
  }
  return streak;
}

/** The goals after advancing: the main goal is archived (newest first) and the next one becomes main. */
export function advanceGoals(
  goals: LearnerGoal[],
  completed: CompletedLearnerGoal[],
  now: Date,
): {
  goals: LearnerGoal[];
  completedGoals: CompletedLearnerGoal[];
  archived: CompletedLearnerGoal | null;
} {
  const [main, ...rest] = goals;
  if (!main) {
    return {
      goals,
      completedGoals: completed,
      archived: null,
    };
  }
  const archived: CompletedLearnerGoal = {
    ...main,
    completedAt: now.toISOString(),
  };
  return {
    goals: rest,
    completedGoals: [archived, ...completed].slice(0, MAX_COMPLETED_GOALS),
    archived,
  };
}

/** One goal as the LLM sends it: like a stored goal, but the id is optional (the server mints one). */
export interface StudyGoalInput {
  id?: string;
  title: string;
  notes?: string | null;
  learningAreas?: LearningArea[];
  grammarPointIds?: string[];
  resources?: GoalResource[];
}

/** `PUT /api/study/goals`: the whole ordered list, first is main. */
export interface SetStudyGoalsInput {
  goals: StudyGoalInput[];
}

/** Ids in `grammarPointIds` that name no grammar point, across every goal. */
export function unknownGrammarPointIds(goals: StudyGoalInput[], knownIds: Set<string>): string[] {
  return [...new Set(goals.flatMap(g => g.grammarPointIds ?? []).filter(id => !knownIds.has(id)))];
}

/** Fill a goal input's defaults (trimmed text, empty lists, deduped ids) with `makeId` for a new id. */
export function normalizeGoalInput(goal: StudyGoalInput, makeId: () => string): LearnerGoal {
  return {
    id: goal.id || makeId(),
    title: goal.title.trim(),
    notes: goal.notes?.trim() || null,
    learningAreas: [...new Set(goal.learningAreas ?? [])],
    grammarPointIds: [...new Set(goal.grammarPointIds ?? [])],
    resources: dedupeResources(goal.resources ?? []),
  };
}

/** One entry per resource, its section ids merged and deduped. */
function dedupeResources(resources: GoalResource[]): GoalResource[] {
  const byId = new Map<string, Set<string>>();
  for (const r of resources) {
    const sections = byId.get(r.resourceId) ?? new Set<string>();
    for (const id of r.sectionIds) sections.add(id);
    byId.set(r.resourceId, sections);
  }
  return [...byId.entries()].map(([resourceId, sections]) => ({
    resourceId,
    sectionIds: [...sections],
  }));
}
