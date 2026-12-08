/**
 * The pure feedback reducer: how one "easy / i+1 / hard" rating moves mastery. Each rating is an
 * exponential moving average step, `m += rate × (value − m)`:
 *
 * - the **target** moves toward 0.9 (easy), 0.6 (i+1) or 0.3 (hard) at rate 0.3;
 * - on **easy**, every other unit in the sentence moves toward 1.0 at rate 0.05 (they were clearly known);
 * - on **hard**, the least-known other unit is **blamed**: pulled down toward 0.5 at rate 0.3 if it was
 *   above that (it was probably the real blocker), and reported either way;
 * - on **i+1**, the other units are left alone (the calibration was right).
 *
 * The profile folds every stored event through this, in order, so the formula can change without a
 * data migration (the log is the source of truth, like XP).
 */

import type { MasteryProfile } from "@/services/discovery/select";
import type { FeedbackDifficulty, MasteryChange, UnitRef } from "@sentence-bank/types";

import {
  FEEDBACK_EASY_OTHERS_RATE,
  FEEDBACK_HARD_BLAME_VALUE,
  FEEDBACK_TARGET_RATE,
  FEEDBACK_TARGET_VALUE,
} from "@sentence-bank/types";

import { DEFAULT_VETTED_GRAMMAR_MASTERY, vocabMastery } from "@/services/discovery/select";

export interface FeedbackEvent {
  difficulty: FeedbackDifficulty;
  target: UnitRef | null;
  units: UnitRef[];
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export const unitKey = (unit: UnitRef) =>
  unit.kind === "vocab" ? `vocab:${unit.lemma}` : `grammar:${unit.grammarPointId}`;

/** A unit's current mastery, or null for a word the learner ejected or blocklisted. */
export function masteryOf(profile: MasteryProfile, unit: UnitRef): number | null {
  if (unit.kind === "grammar")
    return profile.grammar.get(unit.grammarPointId) ?? DEFAULT_VETTED_GRAMMAR_MASTERY;
  const entry = vocabMastery(unit.lemma, profile);
  return entry ? entry.mastery : null;
}

function setMastery(profile: MasteryProfile, unit: UnitRef, mastery: number): void {
  if (unit.kind === "grammar") {
    profile.grammar.set(unit.grammarPointId, mastery);
    return;
  }
  profile.vocab.set(unit.lemma, {
    ...profile.vocab.get(unit.lemma),
    mastery,
  });
}

const step = (from: number, toward: number, rate: number) => round(from + rate * (toward - from));

/**
 * Apply one event to `profile` **in place** and return what moved. Ignored words are skipped. A unit
 * listed twice counts once. Changes that round to nothing are left out, except the blamed unit.
 */
export function applyFeedbackEvent(
  profile: MasteryProfile,
  event: FeedbackEvent,
): Omit<MasteryChange, "label">[] {
  const changes: Omit<MasteryChange, "label">[] = [];
  const targetKey = event.target ? unitKey(event.target) : null;

  if (event.target) {
    const before = masteryOf(profile, event.target);
    if (before !== null) {
      const after = step(before, FEEDBACK_TARGET_VALUE[event.difficulty], FEEDBACK_TARGET_RATE);
      setMastery(profile, event.target, after);
      if (after !== before)
        changes.push({
          unit: event.target,
          role: "target",
          before,
          after,
        });
    }
  }

  const seen = new Set<string>(targetKey ? [targetKey] : []);
  const others: { unit: UnitRef; mastery: number }[] = [];
  for (const unit of event.units) {
    const key = unitKey(unit);
    if (seen.has(key)) continue;
    seen.add(key);
    const mastery = masteryOf(profile, unit);
    if (mastery !== null)
      others.push({
        unit,
        mastery,
      });
  }

  if (event.difficulty === "easy") {
    for (const { unit, mastery } of others) {
      const after = step(mastery, 1, FEEDBACK_EASY_OTHERS_RATE);
      if (after === mastery) continue;
      setMastery(profile, unit, after);
      changes.push({
        unit,
        role: "other",
        before: mastery,
        after,
      });
    }
  } else if (event.difficulty === "hard" && others.length > 0) {
    const blamed = others.reduce((min, o) => (o.mastery < min.mastery ? o : min));
    const after =
      blamed.mastery > FEEDBACK_HARD_BLAME_VALUE
        ? step(blamed.mastery, FEEDBACK_HARD_BLAME_VALUE, FEEDBACK_TARGET_RATE)
        : blamed.mastery;
    if (after !== blamed.mastery) setMastery(profile, blamed.unit, after);
    changes.push({
      unit: blamed.unit,
      role: "blamed",
      before: blamed.mastery,
      after,
    });
  }
  return changes;
}
