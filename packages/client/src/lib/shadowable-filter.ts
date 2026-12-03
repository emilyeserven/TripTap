import type { Sentence, ShadowableState } from "@sentence-bank/types";

import { effectiveShadowable, stateFromShadowable } from "@sentence-bank/types";

/** A sentence-list filter on shadowability: everything, or one of the three states. */
export type ShadowableFilter = "all" | ShadowableState;

export const SHADOWABLE_FILTER_OPTIONS: { value: ShadowableFilter;
  label: string; }[] = [
  {
    value: "all",
    label: "Any shadowability",
  },
  {
    value: "yes",
    label: "Shadowable",
  },
  {
    value: "no",
    label: "Not shadowable",
  },
  {
    value: "unset",
    label: "Undecided",
  },
];

/**
 * Whether a sentence passes the filter. "Shadowable" / "Not shadowable" use the effective state (so
 * an undecided, uncorrected mine-kind sentence counts as not shadowable), while "Undecided" uses the
 * stored one, so it lists exactly the sentences still waiting for a call.
 */
export function matchesShadowableFilter(
  sentence: Pick<Sentence, "kind" | "shadowable" | "correction">,
  filter: ShadowableFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "unset") return stateFromShadowable(sentence.shadowable) === "unset";
  return effectiveShadowable(sentence) === (filter === "yes");
}

/** A one-line description of a sentence's shadowability, for the trigger's label and tooltip. */
export function shadowableLabel(
  sentence: Pick<Sentence, "kind" | "shadowable" | "correction">,
): string {
  if (sentence.shadowable === true) return "Shadowable";
  if (sentence.shadowable === false) return "Not shadowable";
  return effectiveShadowable(sentence) === false
    ? "Not shadowable until corrected (undecided)"
    : "Shadowability undecided";
}
