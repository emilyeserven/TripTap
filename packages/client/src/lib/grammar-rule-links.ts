import type { RuleLinkSuggestion } from "@sentence-bank/types";

/** Select value meaning "not linked to any rule" (Radix Select can't use an empty string). */
export const NO_RULE = "__none__";

/** One write the review screen will make: link a point to a rule, or unlink it (`null`). */
export interface RuleLinkChange {
  pointId: string;
  ruleSlug: string | null;
}

/** What a row starts on: its current link, else the proposal, else no rule. */
export function initialChoice(s: RuleLinkSuggestion): string {
  return s.currentSlug ?? s.suggestion?.slug ?? NO_RULE;
}

/** Review order: proposals waiting on a decision, then already-linked points, then the rest. */
export function rowGroup(s: RuleLinkSuggestion): "proposed" | "linked" | "none" {
  if (s.currentSlug) return "linked";
  return s.suggestion ? "proposed" : "none";
}

/** Only rows whose choice differs from what is stored become writes. */
export function changesToApply(
  suggestions: RuleLinkSuggestion[],
  choices: Record<string, string>,
): RuleLinkChange[] {
  return suggestions.flatMap(s => {
    const choice = choices[s.pointId] ?? initialChoice(s);
    const ruleSlug = choice === NO_RULE ? null : choice;
    return ruleSlug === s.currentSlug
      ? []
      : [
          {
            pointId: s.pointId,
            ruleSlug,
          },
        ];
  });
}
