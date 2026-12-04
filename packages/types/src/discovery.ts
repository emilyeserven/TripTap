/**
 * Wire contract for `GET /api/discovery/i-plus-one` — i+1 sentence discovery.
 *
 * The engine gathers candidate sentences for a target word or grammar point (Renshuu, Tatoeba, the
 * learner's own sentence bank, and AI-lesson sentences as a last resort), analyzes each one, and keeps
 * those where the only parts the learner doesn't know yet are the target plus at most
 * `maxUnknown − 1` extras. `newParts` names those parts and where they sit, so a presenter can say
 * exactly what is new in each sentence.
 *
 * The learner's own (`mine`) sentences are never candidates: they are evidence of what the learner
 * knows, not model sentences.
 */

import type { GrammarMatch } from "./grammar-analysis.js";
import type { FuriToken } from "./index.js";

/** Where a candidate sentence came from. `ai-lesson` only ever fills a shortfall. */
export const DISCOVERY_SOURCES = ["renshuu", "tatoeba", "bank", "ai-lesson"] as const;
export type DiscoverySource = (typeof DISCOVERY_SOURCES)[number];

/** The sources a quota may name. `ai-lesson` is not one: it is a fallback, not a pool you ask for. */
export const QUOTA_SOURCES = ["renshuu", "tatoeba", "bank"] as const;
export type QuotaSource = (typeof QUOTA_SOURCES)[number];

export const DEFAULT_DISCOVERY_QUOTA = "renshuu:3,tatoeba:2";
/** Most sentences one source may be asked for. */
export const MAX_QUOTA_PER_SOURCE = 10;
/** Default and maximum new parts per sentence, the target included (2 = i+2). */
export const DEFAULT_MAX_UNKNOWN = 2;
export const MAX_MAX_UNKNOWN = 3;
/** A unit counts as known at or above this mastery. */
export const KNOWN_THRESHOLD = 0.7;

export type DiscoveryTargetKind = "vocab" | "grammar";

export interface IPlusOneQuery {
  /** A word (食べる), or a grammar point id, rule slug (`te-shimau`) or title (〜てしまう). */
  target: string;
  /** Default `auto`: a grammar point if one matches `target`, else a word. */
  targetKind?: DiscoveryTargetKind | "auto";
  /** Text sent to the upstream searches. Defaults to the word, or the grammar point's pattern (e.g. てしまう). */
  search?: string;
  /** `source:count` pairs, e.g. `renshuu:3,tatoeba:2,bank:2`. Default {@link DEFAULT_DISCOVERY_QUOTA}. */
  quota?: string;
  /** New parts allowed per sentence, the target included. Default 2 (i+2); 1 is strict i+1. */
  maxUnknown?: number;
  /**
   * JSON mastery overrides for "what if" calls, e.g. `{"vocab":{"走る":0.9},"grammar":{"<point id>":0.2}}`.
   * Values are 0–1; they replace whatever TripTap derived for those units, for this call only.
   */
  profileOverride?: string;
}

/** Where a sentence lives, so it can be linked back to or given feedback on. */
export type SentenceRef
  = | { source: "renshuu" | "tatoeba";
    externalId: string; }
    | { source: "bank" | "ai-lesson";
      id: string; };

/** One thing the learner may not know: a word (by dictionary form) or a grammar point. */
export type UnitRef
  = | { kind: "vocab";
    lemma: string; }
    | { kind: "grammar";
      grammarPointId: string; };

export interface NewPart {
  /** Where it sits in the sentence's `text`, for highlighting. */
  span: { start: number;
    end: number;
    text: string; };
  unit: UnitRef;
  /** `target` is what was asked for; `extra` is the additional new part (i+2). */
  role: "target" | "extra";
  /**
   * `unseen`: TripTap has no record of it. `learning`: seen, but below the known threshold. `known`
   * only ever appears on the target, when the learner already knows it.
   */
  status: "unseen" | "learning" | "known";
  /** Current mastery, 0–1 (0 when unseen). */
  mastery: number;
  /** The word with its reading (and meaning when TripTap has one), or the grammar point's title. */
  label: string;
  /** The word is already in TripTap's vocab queue (always false for grammar). */
  inQueue: boolean;
}

export interface DiscoverySentence {
  ref: SentenceRef;
  /** NFKC-normalized text; every span indexes into this. */
  text: string;
  reading: FuriToken[] | null;
  translation: string | null;
  /** Everything in the sentence the learner doesn't know yet, target first. */
  newParts: NewPart[];
  /** `newParts.length`: 1 = i+1, 2 = i+2. */
  plusN: number;
  /** Share of the sentence's content words already known, 0–1. */
  coverage: number;
  /** Ranking score, higher first. Only meaningful within one response. */
  score: number;
  /** Vetted grammar found in the sentence (the analyzer's matches), so it needn't be analyzed again. */
  grammar: GrammarMatch[];
  /** Rules that fired on grammar the learner hasn't vetted yet. Informational: never counted as new parts. */
  unvettedRules: string[];
  /** Attribution that must travel with the sentence (Tatoeba is CC BY). */
  license: string | null;
  /** True for AI-lesson sentences used to fill a shortfall. */
  fallback: boolean;
}

export interface DiscoveryShortfall {
  source: DiscoverySource;
  wanted: number;
  got: number;
  /** Why the quota wasn't met. */
  reason: "not-enough-matches" | "not-configured" | "unavailable";
}

export interface DiscoverySet {
  target: {
    kind: DiscoveryTargetKind;
    /** The grammar point id, for a grammar target. */
    id: string | null;
    label: string;
    /** The text the upstream searches were run with. */
    search: string;
  };
  maxUnknown: number;
  sentences: DiscoverySentence[];
  shortfall: DiscoveryShortfall[];
  /** How many candidates each source returned before filtering. */
  examined: Partial<Record<DiscoverySource, number>>;
  profile: {
    knownThreshold: number;
    /** Words and grammar points TripTap has a mastery record for. */
    vocabUnits: number;
    grammarUnits: number;
    overridden: boolean;
  };
}

export type DiscoveryQuota = Partial<Record<QuotaSource, number>>;

/**
 * Parse a quota string (`renshuu:3,tatoeba:2`). Returns the quota, or an error message naming the bad
 * part. A repeated source keeps its last count; a count of 0 drops the source.
 */
export function parseQuota(input: string): { quota: DiscoveryQuota } | { error: string } {
  const counts = new Map<QuotaSource, number>();
  const parts = input.split(",").map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return {
    error: "quota is empty",
  };
  for (const part of parts) {
    const m = /^([a-z-]+):(\d+)$/.exec(part);
    if (!m) return {
      error: `quota part "${part}" is not source:count`,
    };
    const source = m[1] as QuotaSource;
    if (!(QUOTA_SOURCES as readonly string[]).includes(source)) {
      return {
        error: `quota source "${m[1]}" is not one of ${QUOTA_SOURCES.join(", ")}`,
      };
    }
    const count = Number(m[2]);
    if (count > MAX_QUOTA_PER_SOURCE) return {
      error: `quota for ${source} is over ${MAX_QUOTA_PER_SOURCE}`,
    };
    counts.set(source, count);
  }
  const quota: DiscoveryQuota = Object.fromEntries([...counts].filter(([, n]) => n > 0));
  if (Object.keys(quota).length === 0) return {
    error: "quota asks for no sentences",
  };
  return {
    quota,
  };
}
