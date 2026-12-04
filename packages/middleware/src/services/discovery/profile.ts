/**
 * The learner's mastery profile for i+1 discovery, derived on read from what TripTap already stores
 * (like XP and Kanji): nothing new is written. Signals, strongest first:
 *
 * - Vocab queue (`vocab`): queued words are explicitly not known yet (0.2); words already handed to
 *   Renshuu (`added`, or Renshuu reports them `studying`) are being learned (0.6); ejected words and
 *   the blocklist are ignored, so an obscure word never blocks a sentence.
 * - Words in the learner's sentences: practice cards (0.8), their own corrected sentences (0.75) and
 *   bank sentences they collected (0.7). The learner's own sentences are evidence only, never candidates.
 * - Grammar: points in a current goal are being learned (0.5); points of completed goals are known
 *   (0.9); any other settled point counts as known (see `DEFAULT_VETTED_GRAMMAR_MASTERY`).
 *
 * Ejected and blocklisted words stay ignored whatever else says. `profileOverride` covers "what if"
 * calls on top of all of it.
 */

import type { MasteryProfile, VocabMastery } from "@/services/discovery/select";

import { asc, inArray } from "drizzle-orm";
import { db } from "@/db";
import { renshuuWords, sentences, studyFeedback, vocab, vocabBlocklist } from "@/db/schema";
import { isContentToken, lemmaOf } from "@/services/discovery/select";
import { normalizeText, tokenize } from "@/services/nlp/tokenize";
import { refreshRenshuuWordsIfStale } from "@/services/renshuu/word-sync";
import { getLearnerProfile } from "@/services/settings";
import { applyFeedbackEvent } from "@/services/study-feedback/mastery";

export const MASTERY = {
  queued: 0.2,
  inRenshuu: 0.6,
  renshuuFloor: 0.3,
  practice: 0.8,
  mine: 0.75,
  bank: 0.7,
  goalGrammar: 0.5,
  completedGoalGrammar: 0.9,
} as const;

const SENTENCE_KIND_MASTERY = {
  practice: MASTERY.practice,
  mine: MASTERY.mine,
  bank: MASTERY.bank,
} as const;

/** Tokenizing the whole corpus is the slow part, so its lemmas are kept for a while. */
const CORPUS_TTL_MS = 10 * 60_000;
const PROFILE_TTL_MS = 60_000;

let corpusCache: { at: number;
  lemmas: Map<string, number>; } | null = null;
let profileCache: { at: number;
  profile: MasteryProfile; } | null = null;

/** Highest mastery each lemma earns from the sentences it appears in. */
async function corpusLemmas(now: number): Promise<Map<string, number>> {
  if (corpusCache && now - corpusCache.at < CORPUS_TTL_MS) return corpusCache.lemmas;
  const rows = await db
    .select({
      kind: sentences.kind,
      text: sentences.text,
      correction: sentences.correction,
    })
    .from(sentences)
    .where(inArray(sentences.kind, ["bank", "mine", "practice"]));

  const lemmas = new Map<string, number>();
  for (const row of rows) {
    // A mine-kind sentence counts in its corrected form: the learner's mistakes are not evidence.
    const text = row.kind === "mine" ? row.correction : row.text;
    if (!text?.trim()) continue;
    const mastery = SENTENCE_KIND_MASTERY[row.kind];
    for (const token of await tokenize(normalizeText(text))) {
      if (!isContentToken(token)) continue;
      const lemma = lemmaOf(token);
      if ((lemmas.get(lemma) ?? 0) < mastery) lemmas.set(lemma, mastery);
    }
  }
  corpusCache = {
    at: now,
    lemmas,
  };
  return lemmas;
}

/** Drop the cached profile, e.g. after a feedback write, so the next read rebuilds it. */
export function invalidateMasteryProfile(): void {
  profileCache = null;
}

/** Renshuu's percent as mastery: at least the floor, since a studied word is being learned. */
export function renshuuMastery(perc: number | null): number {
  return perc === null ? MASTERY.inRenshuu : Math.max(MASTERY.renshuuFloor, perc / 100);
}

/** Build (or reuse, for up to a minute) the learner's profile. */
export async function loadMasteryProfile(now = Date.now()): Promise<MasteryProfile> {
  if (profileCache && now - profileCache.at < PROFILE_TTL_MS) return profileCache.profile;

  const [lemmas, words, blocked, learner, studied, feedback] = await Promise.all([
    corpusLemmas(now),
    db.select({
      term: vocab.term,
      reading: vocab.reading,
      meaning: vocab.meaning,
      queueState: vocab.queueState,
      renshuuStatus: vocab.renshuuStatus,
    }).from(vocab),
    db.select({
      term: vocabBlocklist.term,
    }).from(vocabBlocklist),
    getLearnerProfile(),
    db.select({
      kanji: renshuuWords.kanji,
      kana: renshuuWords.kana,
      masteryPerc: renshuuWords.masteryPerc,
      syncedAt: renshuuWords.syncedAt,
    }).from(renshuuWords),
    db.select({
      difficulty: studyFeedback.difficulty,
      target: studyFeedback.target,
      units: studyFeedback.units,
    }).from(studyFeedback).orderBy(asc(studyFeedback.createdAt)),
  ]);

  const vocabMap = new Map<string, VocabMastery>();
  for (const [lemma, mastery] of lemmas) vocabMap.set(lemma, {
    mastery,
  });
  for (const word of words) {
    const term = normalizeText(word.term);
    const base = {
      reading: word.reading,
      meaning: word.meaning,
    };
    if (word.queueState === "ejected") {
      vocabMap.set(term, {
        ...base,
        mastery: 0,
        ignored: true,
      });
    }
    else if (word.queueState === "added" || word.renshuuStatus === "studying") {
      vocabMap.set(term, {
        ...base,
        mastery: MASTERY.inRenshuu,
        inRenshuu: true,
      });
    }
    else {
      vocabMap.set(term, {
        ...base,
        mastery: MASTERY.queued,
        inQueue: true,
      });
    }
  }
  // Renshuu is where vocab is studied, so its word list outranks the queue and the corpus.
  let lastSynced: Date | null = null;
  for (const word of studied) {
    const mastery = renshuuMastery(word.masteryPerc);
    const keys = [word.kanji, word.kana].filter((k): k is string => !!k).map(normalizeText);
    for (const [i, key] of keys.entries()) {
      const existing = vocabMap.get(key);
      if (existing?.ignored) continue;
      // A kana key is shared by homophones (はし: 橋, 箸): it never replaces another Renshuu word.
      if (i > 0 && existing?.inRenshuu) continue;
      vocabMap.set(key, {
        ...existing,
        mastery,
        inQueue: false,
        inRenshuu: true,
      });
    }
    if (!lastSynced || word.syncedAt > lastSynced) lastSynced = word.syncedAt;
  }
  refreshRenshuuWordsIfStale(lastSynced, now);

  for (const entry of blocked) {
    vocabMap.set(normalizeText(entry.term), {
      mastery: 0,
      ignored: true,
    });
  }

  const grammar = new Map<string, number>();
  for (const goal of learner.completedGoals) {
    for (const id of goal.grammarPointIds) grammar.set(id, MASTERY.completedGoalGrammar);
  }
  for (const goal of learner.goals) {
    for (const id of goal.grammarPointIds) grammar.set(id, MASTERY.goalGrammar);
  }

  const profile: MasteryProfile = {
    vocab: vocabMap,
    grammar,
  };
  for (const event of feedback) applyFeedbackEvent(profile, event);
  profileCache = {
    at: now,
    profile,
  };
  return profile;
}

export interface ProfileOverride {
  vocab?: Record<string, number>;
  grammar?: Record<string, number>;
}

/**
 * Parse `profileOverride` (JSON). Returns the override, or an error message. Values must be numbers
 * from 0 to 1.
 */
export function parseProfileOverride(raw: string): { override: ProfileOverride } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  }
  catch {
    return {
      error: "profileOverride is not valid JSON",
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      error: "profileOverride must be an object like {\"vocab\":{\"走る\":0.9}}",
    };
  }
  const out: ProfileOverride = {};
  for (const key of Object.keys(parsed)) {
    if (key !== "vocab" && key !== "grammar") return {
      error: `profileOverride key "${key}" is not vocab or grammar`,
    };
    const map = (parsed as Record<string, unknown>)[key];
    if (!map || typeof map !== "object" || Array.isArray(map)) {
      return {
        error: `profileOverride.${key} must be an object of unit → mastery`,
      };
    }
    const values: Record<string, number> = {};
    for (const [unit, value] of Object.entries(map)) {
      if (typeof value !== "number" || value < 0 || value > 1) {
        return {
          error: `profileOverride.${key}["${unit}"] must be a number from 0 to 1`,
        };
      }
      values[key === "vocab" ? normalizeText(unit) : unit] = value;
    }
    out[key] = values;
  }
  return {
    override: out,
  };
}

/** A copy of `profile` with the override applied. An overridden word is never ignored. */
export function applyOverride(profile: MasteryProfile, override: ProfileOverride): MasteryProfile {
  const vocabMap = new Map(profile.vocab);
  for (const [lemma, mastery] of Object.entries(override.vocab ?? {})) {
    // An overridden word is never ignored, even if it was ejected.
    vocabMap.set(lemma, {
      ...vocabMap.get(lemma),
      mastery,
      ignored: false,
      overridden: true,
    });
  }
  const grammar = new Map(profile.grammar);
  for (const [id, mastery] of Object.entries(override.grammar ?? {})) grammar.set(id, mastery);
  return {
    vocab: vocabMap,
    grammar,
  };
}
