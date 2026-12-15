import { describe, expect, it } from "vitest";

import { matchesShadowableFilter } from "./shadowable-filter";

const row = (
  kind: "bank" | "mine",
  shadowable: boolean | null,
  correction: string | null = null,
) => ({
  kind,
  shadowable,
  correction,
});

describe("matchesShadowableFilter", () => {
  it("passes everything for 'all'", () => {
    expect(matchesShadowableFilter(row("bank", false), "all")).toBe(true);
  });

  it("matches the stored flag when one is set", () => {
    expect(matchesShadowableFilter(row("bank", true), "yes")).toBe(true);
    expect(matchesShadowableFilter(row("bank", false), "no")).toBe(true);
    expect(matchesShadowableFilter(row("mine", true), "no")).toBe(false);
  });

  it("treats an undecided, uncorrected mine sentence as not shadowable", () => {
    expect(matchesShadowableFilter(row("mine", null), "no")).toBe(true);
    expect(matchesShadowableFilter(row("mine", null), "yes")).toBe(false);
    // ...but still lists it as undecided, since nobody has made the call.
    expect(matchesShadowableFilter(row("mine", null), "unset")).toBe(true);
  });

  it("leaves a corrected mine sentence and an undecided bank sentence undecided", () => {
    expect(matchesShadowableFilter(row("mine", null, "直した文"), "no")).toBe(false);
    expect(matchesShadowableFilter(row("bank", null), "no")).toBe(false);
    expect(matchesShadowableFilter(row("bank", null), "unset")).toBe(true);
  });
});
