import type {
  Sentence,
  SentenceAuthorship,
  SentenceSortState,
  Source,
  TextLevel,
} from "@sentence-bank/types";

import {
  effectiveTextLevel,
  SENTENCE_AUTHORSHIP_INFO,
  SENTENCE_AUTHORSHIPS,
  SENTENCE_SORT_STATE_LABELS,
  SENTENCE_SORT_STATES,
  TEXT_LEVEL_LABELS,
  TEXT_LEVELS,
} from "@sentence-bank/types";

/**
 * List filters over the trust facts on a sentence (written by / text level / sorted). The rules
 * themselves live in `types/src/sentence-provenance.ts`; this is only the filter-option wiring, kept
 * out of the views so each one stays a list of sections.
 */

export type AuthorshipFilter = "all" | SentenceAuthorship | "unknown";
export type SortStateFilter = "all" | SentenceSortState;
export type TextLevelFilter = "all" | TextLevel | "unknown";

export const AUTHORSHIP_FILTER_OPTIONS: { value: AuthorshipFilter;
  label: string; }[] = [
  {
    value: "all",
    label: "Written by anyone",
  },
  ...SENTENCE_AUTHORSHIPS.map(a => ({
    value: a,
    label: SENTENCE_AUTHORSHIP_INFO[a].label,
  })),
  {
    value: "unknown",
    label: "Not recorded",
  },
];

export const SORT_STATE_FILTER_OPTIONS: { value: SortStateFilter;
  label: string; }[] = [
  {
    value: "all",
    label: "Sorted or not",
  },
  ...SENTENCE_SORT_STATES.map(s => ({
    value: s,
    label: SENTENCE_SORT_STATE_LABELS[s],
  })),
];

export const TEXT_LEVEL_FILTER_OPTIONS: { value: TextLevelFilter;
  label: string; }[] = [
  {
    value: "all",
    label: "Any text level",
  },
  ...TEXT_LEVELS.map(l => ({
    value: l,
    label: TEXT_LEVEL_LABELS[l],
  })),
  {
    value: "unknown",
    label: "Not recorded",
  },
];

/** The three trust filters a list can apply at once. */
export interface TrustFilters {
  authorship: AuthorshipFilter;
  sortState: SortStateFilter;
  textLevel: TextLevelFilter;
}

export const NO_TRUST_FILTERS: TrustFilters = {
  authorship: "all",
  sortState: "all",
  textLevel: "all",
};

/** True when any trust filter is narrowing the list. */
export function hasTrustFilter(filters: TrustFilters): boolean {
  return filters.authorship !== "all" || filters.sortState !== "all" || filters.textLevel !== "all";
}

/**
 * Whether a sentence passes all three filters. Text level is matched on the effective value, so a
 * sentence with no override matches its Origin's (inherited) level.
 */
export function matchesTrustFilters(
  sentence: Pick<Sentence, "authorship" | "sortState" | "textLevel" | "sourceId">,
  filters: TrustFilters,
  sources: readonly Source[] | undefined,
): boolean {
  if (filters.authorship !== "all" && (sentence.authorship ?? "unknown") !== filters.authorship) {
    return false;
  }
  if (filters.sortState !== "all" && sentence.sortState !== filters.sortState) return false;
  if (filters.textLevel === "all") return true;
  return (effectiveTextLevel(sentence, sources ?? []) ?? "unknown") === filters.textLevel;
}
