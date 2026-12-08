/**
 * Study feedback (`POST /api/study/feedback`): record an easy / i+1 / hard rating of a sentence and
 * report how it moved the learner's mastery. The sentence is re-analyzed (Renshuu and Tatoeba
 * sentences aren't stored), its units are stored with the event, and the i+1 profile folds the event
 * in from then on. The sentence's words the profile doesn't know yet are looked up in Renshuu first
 * (a few, cached), so a word studied there isn't blamed as unknown. Nothing is written to Renshuu.
 */

import type { MasteryProfile } from "@/services/discovery/select";
import type {
  AnalyzeSentenceResult,
  MasteryChange,
  StudyFeedbackEntry,
  StudyFeedbackInput,
  StudyFeedbackResult,
  UnitRef,
} from "@sentence-bank/types";

import { desc } from "drizzle-orm";

import { db } from "@/db";
import { grammarPoints, studyFeedback } from "@/db/schema";
import {
  invalidateMasteryProfile,
  loadMasteryProfile,
  lookUpUnknownRenshuuWords,
} from "@/services/discovery/profile";
import { isContentToken, lemmaOf } from "@/services/discovery/select";
import { analyzeSentence } from "@/services/grammar-analysis";
import { normalizeText } from "@/services/nlp/tokenize";
import { toIso } from "@/services/rows";
import { applyFeedbackEvent, unitKey } from "@/services/study-feedback/mastery";

/** A request that can't be recorded as asked (400). */
export class StudyFeedbackError extends Error {}

interface PointRef {
  id: string;
  title: string;
  status: string;
}

export interface FeedbackDeps {
  analyze?: (sentence: string) => Promise<AnalyzeSentenceResult>;
  loadProfile?: () => Promise<MasteryProfile>;
  /** Ask Renshuu about the sentence's unknown words (a few, cached) and return the updated profile. */
  lookUpWords?: (lemmas: string[], profile: MasteryProfile) => Promise<MasteryProfile>;
  grammarPoints?: () => Promise<PointRef[]>;
  save?: (
    row: Omit<StudyFeedbackEntry, "id" | "createdAt">,
  ) => Promise<{ id: string; createdAt: string }>;
}

/** Every word (by dictionary form) and vetted grammar point the analyzer found, once each, in order. */
export function unitsOf(analysis: AnalyzeSentenceResult): UnitRef[] {
  const units: UnitRef[] = [];
  const seen = new Set<string>();
  const add = (unit: UnitRef) => {
    const key = unitKey(unit);
    if (seen.has(key)) return;
    seen.add(key);
    units.push(unit);
  };
  for (const token of analysis.tokens) {
    if (isContentToken(token))
      add({
        kind: "vocab",
        lemma: lemmaOf(token),
      });
  }
  for (const match of analysis.matches) {
    const top = match.readings[0];
    if (top)
      add({
        kind: "grammar",
        grammarPointId: top.grammarPointId,
      });
  }
  return units;
}

const defaultSave: NonNullable<FeedbackDeps["save"]> = async row => {
  const [saved] = await db.insert(studyFeedback).values(row).returning({
    id: studyFeedback.id,
    createdAt: studyFeedback.createdAt,
  });
  return {
    id: saved.id,
    createdAt: toIso(saved.createdAt),
  };
};

/** Record one rating. Throws {@link StudyFeedbackError} for an unusable target or grammar point. */
export async function recordStudyFeedback(
  input: StudyFeedbackInput,
  deps: FeedbackDeps = {},
): Promise<StudyFeedbackResult> {
  const analyze =
    deps.analyze ??
    (sentence =>
      analyzeSentence({
        sentence,
      }));
  const loadProfile = deps.loadProfile ?? (() => loadMasteryProfile());
  const listPoints =
    deps.grammarPoints ??
    (() =>
      db
        .select({
          id: grammarPoints.id,
          title: grammarPoints.title,
          status: grammarPoints.status,
        })
        .from(grammarPoints));

  const text = normalizeText(input.text);
  if (!text) throw new StudyFeedbackError("text is empty");
  if (
    input.target?.kind === "grammar" &&
    input.grammarPointId &&
    input.target.grammarPointId !== input.grammarPointId
  ) {
    throw new StudyFeedbackError(
      "target and grammarPointId name different grammar points; send one",
    );
  }

  const pointId =
    input.target?.kind === "grammar" ? input.target.grammarPointId : input.grammarPointId;
  const points = await listPoints();
  const titles = new Map(points.map(p => [p.id, p.title]));
  if (pointId) {
    const point = points.find(p => p.id === pointId);
    if (!point) throw new StudyFeedbackError(`No grammar point with id ${pointId}`);
    if (point.status !== "settled") {
      throw new StudyFeedbackError(
        `Grammar point "${point.title}" is ${point.status}, not settled; only settled points take feedback`,
      );
    }
  }

  const analysis = await analyze(text);
  const units = unitsOf(analysis);
  let target: UnitRef | null =
    input.target ??
    (pointId
      ? {
          kind: "grammar",
          grammarPointId: pointId,
        }
      : null);
  if (target?.kind === "vocab") {
    const lemma = normalizeText(target.lemma);
    target = {
      kind: "vocab",
      lemma,
    };
    const inUnits = units.some(u => u.kind === "vocab" && u.lemma === lemma);
    if (!inUnits && !analysis.sentence.includes(lemma)) {
      throw new StudyFeedbackError(`The target word "${lemma}" isn't in the sentence`);
    }
    if (!inUnits) units.push(target);
  }

  // Work on a copy: the cached profile only changes by being rebuilt with the stored event.
  const base = await (deps.lookUpWords ?? lookUpUnknownRenshuuWords)(
    units.flatMap(u => (u.kind === "vocab" ? [u.lemma] : [])),
    await loadProfile(),
  );
  const profile: MasteryProfile = {
    vocab: new Map(base.vocab),
    grammar: new Map(base.grammar),
  };
  const moved = applyFeedbackEvent(profile, {
    difficulty: input.difficulty,
    target,
    units,
  });

  const saved = await (deps.save ?? defaultSave)({
    difficulty: input.difficulty,
    sentenceSource: input.ref?.source ?? "text",
    sentenceRef: input.ref
      ? "externalId" in input.ref
        ? input.ref.externalId
        : input.ref.id
      : null,
    sentenceText: text,
    target,
    grammarPointId: pointId ?? null,
    units,
  });
  invalidateMasteryProfile();

  const labelOf = (unit: UnitRef) =>
    unit.kind === "vocab" ? unit.lemma : (titles.get(unit.grammarPointId) ?? unit.grammarPointId);
  const changes: MasteryChange[] = moved.map(change => ({
    ...change,
    label: labelOf(change.unit),
  }));
  const suggestQueue = changes.flatMap(change => {
    if (change.role !== "blamed" || change.unit.kind !== "vocab") return [];
    const entry = base.vocab.get(change.unit.lemma);
    if (entry?.inQueue || entry?.inRenshuu) return [];
    return [
      {
        lemma: change.unit.lemma,
        label: change.label,
      },
    ];
  });

  return {
    id: saved.id,
    difficulty: input.difficulty,
    createdAt: saved.createdAt,
    changes,
    suggestQueue,
  };
}

/** The most recent ratings, newest first. */
export async function listStudyFeedback(limit = 20): Promise<StudyFeedbackEntry[]> {
  const rows = await db
    .select()
    .from(studyFeedback)
    .orderBy(desc(studyFeedback.createdAt))
    .limit(limit);
  return rows.map(r => ({
    id: r.id,
    difficulty: r.difficulty,
    sentenceSource: r.sentenceSource,
    sentenceRef: r.sentenceRef,
    sentenceText: r.sentenceText,
    target: r.target ?? null,
    grammarPointId: r.grammarPointId,
    units: r.units,
    createdAt: toIso(r.createdAt),
  }));
}
