/**
 * Per-sentence shadowability.
 *
 * A sentence is stored as shadowable (`true`), not shadowable (`false`), or undecided (`null`). The
 * stored value always wins; when it is unset, a learner's own uncorrected sentence (mine-kind, no
 * `correction`) reads as not shadowable, because unreviewed learner Japanese is likely unnatural and
 * shouldn't be practised aloud. Shared by the API's list filter docs and every client surface that
 * shows or filters on the state, so they agree.
 */

import type { Sentence } from "./sentence.js";

/** The three states a learner can pick, as used in UI controls and the `?shadowable=` filter. */
export const SHADOWABLE_STATES = ["yes", "no", "unset"] as const;
export type ShadowableState = (typeof SHADOWABLE_STATES)[number];

/** The stored column value for a picked state. */
export function shadowableFromState(state: ShadowableState): boolean | null {
  if (state === "yes") return true;
  if (state === "no") return false;
  return null;
}

/** The picked state for a stored column value. */
export function stateFromShadowable(value: boolean | null): ShadowableState {
  if (value === true) return "yes";
  if (value === false) return "no";
  return "unset";
}

/**
 * How a sentence should be treated for shadowing: `true`/`false` when decided (explicitly, or by the
 * uncorrected-mine default), `null` when nobody has decided.
 */
export function effectiveShadowable(
  sentence: Pick<Sentence, "kind" | "shadowable" | "correction">,
): boolean | null {
  if (sentence.shadowable !== null) return sentence.shadowable;
  if (sentence.kind === "mine" && !sentence.correction?.trim()) return false;
  return null;
}
