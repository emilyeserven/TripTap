/**
 * Wire contract for `POST /api/study/feedback` (rate a sentence easy / i+1 / hard).
 *
 * Feedback is an append-only event. The i+1 profile folds the events, in order, over what TripTap
 * derives on read, as a moving average toward a value per rating: the target moves most, the other
 * units a little. Nothing is ever written to Renshuu.
 */

import type { SentenceRef, UnitRef } from "./discovery.js";

export const FEEDBACK_DIFFICULTIES = ["easy", "i+1", "hard"] as const;
export type FeedbackDifficulty = (typeof FEEDBACK_DIFFICULTIES)[number];

export interface StudyFeedbackInput {
  /** The sentence as shown (needed: Renshuu and Tatoeba sentences aren't stored in TripTap). */
  text: string;
  /** Where the sentence lives, e.g. a discovery result's `ref`. */
  ref?: SentenceRef;
  difficulty: FeedbackDifficulty;
  /** What the sentence was practising, e.g. the discovery target. */
  target?: UnitRef;
  /** Shorthand for a grammar target. Must be a settled grammar point. */
  grammarPointId?: string;
}

/** How one unit's mastery moved. */
export interface MasteryChange {
  unit: UnitRef;
  /** The word or the grammar point's title. */
  label: string;
  /** `target`: what was practised; `blamed`: the least-known other part of a hard sentence; `other`. */
  role: "target" | "blamed" | "other";
  before: number;
  after: number;
}

export interface StudyFeedbackResult {
  id: string;
  difficulty: FeedbackDifficulty;
  createdAt: string;
  /** Only units whose mastery changed (or the blamed unit, even when it didn't). */
  changes: MasteryChange[];
  /**
   * Words the learner could queue: the blamed word of a hard sentence when it is neither in Renshuu
   * nor in TripTap's vocab queue. Offer it; queue only if they agree (`POST /api/vocab/offer`).
   */
  suggestQueue: { lemma: string;
    label: string; }[];
}

export interface StudyFeedbackEntry {
  id: string;
  difficulty: FeedbackDifficulty;
  sentenceSource: string;
  sentenceRef: string | null;
  sentenceText: string;
  target: UnitRef | null;
  grammarPointId: string | null;
  units: UnitRef[];
  createdAt: string;
}

/** Moving-average parameters: where each rating pulls the target, and how fast. */
export const FEEDBACK_TARGET_VALUE: Record<FeedbackDifficulty, number> = {
  "easy": 0.9,
  "i+1": 0.6,
  "hard": 0.3,
};
export const FEEDBACK_TARGET_RATE = 0.3;
/** An easy sentence nudges every other unit toward fully known. */
export const FEEDBACK_EASY_OTHERS_RATE = 0.05;
/** A hard sentence pulls the least-known other unit down toward this, if it was above it. */
export const FEEDBACK_HARD_BLAME_VALUE = 0.5;
