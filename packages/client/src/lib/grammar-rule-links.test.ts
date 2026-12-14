import type { RuleLinkSuggestion } from "@sentence-bank/types";

import { describe, expect, it } from "vitest";

import { changesToApply, initialChoice, NO_RULE, rowGroup } from "@/lib/grammar-rule-links";

function row(
  pointId: string,
  currentSlug: string | null,
  suggested: string | null,
): RuleLinkSuggestion {
  return {
    pointId,
    title: pointId,
    nuance: null,
    currentSlug,
    suggestion: suggested
      ? {
          slug: suggested,
          title: suggested,
          score: 3,
          reasons: [],
          alsoLinkedTo: [],
        }
      : null,
    alternatives: [],
    examplesChecked: 0,
  };
}

describe("grammar rule links", () => {
  it("starts on the current link, then the proposal, then no rule", () => {
    expect(initialChoice(row("a", "tai", "nagara"))).toBe("tai");
    expect(initialChoice(row("b", null, "nagara"))).toBe("nagara");
    expect(initialChoice(row("c", null, null))).toBe(NO_RULE);
  });

  it("groups rows for review", () => {
    expect(rowGroup(row("a", "tai", null))).toBe("linked");
    expect(rowGroup(row("b", null, "tai"))).toBe("proposed");
    expect(rowGroup(row("c", null, null))).toBe("none");
  });

  it("writes accepted proposals and explicit changes only", () => {
    const rows = [
      row("a", null, "tai"),
      row("b", "nagara", "nagara"),
      row("c", null, null),
      row("d", "tara", null),
    ];
    expect(
      changesToApply(rows, {
        d: NO_RULE,
      }),
    ).toEqual([
      {
        pointId: "a",
        ruleSlug: "tai",
      },
      {
        pointId: "d",
        ruleSlug: null,
      },
    ]);
  });

  it("a proposal set back to no rule is not written", () => {
    expect(
      changesToApply([row("a", null, "tai")], {
        a: NO_RULE,
      }),
    ).toEqual([]);
  });
});
