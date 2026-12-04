/**
 * Shared Learner Profile domain types.
 *
 * The profile is a small, single-user document: up to three goals in order. The first is the **main**
 * goal; the others are **sub goals** queued behind it. Nothing advances on its own: when the main goal is
 * done the learner (or the LLM, with the learner's say-so) advances, which archives it into
 * `completedGoals` and promotes the first sub goal. Each goal points at grammar points (`grammar_points`
 * ids), bookmark resources (optionally narrowed to sections) and learning areas. Stored as JSON settings
 * values (`profile.goals`, `profile.completedGoals`), not tables.
 */

import type { LearningArea } from "./question-sheet.js";

/** The most goals a profile can hold — one main goal plus two sub goals, small on purpose. */
export const MAX_LEARNER_GOALS = 3;

/** How many completed goals the archive keeps (newest first). */
export const MAX_COMPLETED_GOALS = 20;

/** A bookmark resource attached to a goal, optionally narrowed to some of its sections. */
export interface GoalResource {
  /** The bookmark's id in the bookmarks app. */
  resourceId: string;
  /** Section ids within it; empty means the whole resource. */
  sectionIds: string[];
}

/** One goal the learner set for themselves. */
export interface LearnerGoal {
  /** Stable client-generated id (via `crypto.randomUUID()`). */
  id: string;
  title: string;
  /** Optional free-text detail; null if none. */
  notes: string | null;
  /** Learning areas this goal targets. */
  learningAreas: LearningArea[];
  /** Grammar points (`grammar_points` ids) this goal covers. Note-backed points share the note's id. */
  grammarPointIds: string[];
  /** Bookmark resources (and sections) this goal works through. */
  resources: GoalResource[];
}

/** A goal that was finished and archived by advancing. */
export interface CompletedLearnerGoal extends LearnerGoal {
  /** ISO-8601 timestamp of the advance. */
  completedAt: string;
}

/** The learner profile document. */
export interface LearnerProfile {
  /** Up to {@link MAX_LEARNER_GOALS} goals; the first is the main goal. */
  goals: LearnerGoal[];
  /** Finished goals, newest first (up to {@link MAX_COMPLETED_GOALS}). */
  completedGoals: CompletedLearnerGoal[];
  /** Minimum XP the learner wants to earn each day; null when no daily goal is set. */
  dailyXpGoal: number | null;
  /**
   * The hour (0–23, local) at which a new day starts for XP/activity counting. Work before this hour
   * counts toward the previous day — e.g. 3 means a session logged at 1am still counts as "yesterday".
   * Defaults to 0 (midnight).
   */
  dayStartHour: number;
}

/** Payload for updating the profile. Tri-state per field: omit = leave, null/empty = clear. */
export interface UpdateLearnerProfileInput {
  goals?: LearnerGoal[] | null;
  dailyXpGoal?: number | null;
  /** 0–23; null resets to the 0 (midnight) default. */
  dayStartHour?: number | null;
}
