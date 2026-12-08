import type { Source, TextLevel } from "@sentence-bank/types";

import {
  defaultAuthorship,
  defaultSortState,
  effectiveTextLevel,
  parseSentenceBankNote,
  sentenceBankUrl,
  sourceTextLevel,
} from "@sentence-bank/types";
import { describe, expect, it } from "vitest";

import { makeSentence } from "@/test-utils/sentence";

import { hasTrustFilter, matchesTrustFilters, NO_TRUST_FILTERS } from "./sentence-trust";

function source(id: string, parentId: string | null, textLevel: TextLevel | null): Source {
  return {
    id,
    name: id,
    type: null,
    author: null,
    url: null,
    notes: null,
    parentId,
    textLevel,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

// magazine (graded) › issue (unset) › page (unset); a native novel; an unlevelled blog.
const sources = [
  source("magazine", null, "graded"),
  source("issue", "magazine", null),
  source("page", "issue", null),
  source("novel", null, "native"),
  source("blog", null, null),
  source("native-insert", "magazine", "native"),
];

describe("text level inheritance", () => {
  it("uses an Origin's own level", () => {
    expect(sourceTextLevel(sources, "novel")).toBe("native");
  });

  it("inherits from the nearest ancestor that sets one", () => {
    expect(sourceTextLevel(sources, "page")).toBe("graded");
    expect(sourceTextLevel(sources, "native-insert")).toBe("native");
  });

  it("is null when nothing in the chain sets one, or the Origin is unknown", () => {
    expect(sourceTextLevel(sources, "blog")).toBeNull();
    expect(sourceTextLevel(sources, "gone")).toBeNull();
    expect(sourceTextLevel(sources, null)).toBeNull();
  });

  it("lets a sentence override its Origin", () => {
    expect(
      effectiveTextLevel(
        {
          textLevel: "native",
          sourceId: "page",
        },
        sources,
      ),
    ).toBe("native");
    expect(
      effectiveTextLevel(
        {
          textLevel: null,
          sourceId: "page",
        },
        sources,
      ),
    ).toBe("graded");
    expect(
      effectiveTextLevel(
        {
          textLevel: null,
          sourceId: null,
        },
        sources,
      ),
    ).toBeNull();
  });
});

describe("create defaults", () => {
  it("infers authorship only from what the row proves", () => {
    expect(
      defaultAuthorship({
        kind: "mine",
      }),
    ).toBe("me");
    expect(
      defaultAuthorship({
        kind: "bank",
        lessonId: "x",
      }),
    ).toBe("me");
    expect(
      defaultAuthorship({
        kind: "bank",
        externalProvider: "tatoeba",
        sourceId: "novel",
      }),
    ).toBe("sentence_bank");
    expect(
      defaultAuthorship({
        kind: "bank",
        captureId: "c",
      }),
    ).toBe("published");
    expect(
      defaultAuthorship({
        kind: "bank",
      }),
    ).toBeNull();
    expect(
      defaultAuthorship({
        kind: "practice",
      }),
    ).toBeNull();
  });

  it("keeps what the learner wrote or chose, and leaves bank rows unsorted", () => {
    expect(defaultSortState("bank")).toBe("unsorted");
    expect(defaultSortState("bank", "parent-id")).toBe("kept");
    expect(defaultSortState("mine")).toBe("kept");
    expect(defaultSortState("practice")).toBe("kept");
  });
});

describe("sentence-bank links", () => {
  it("reads the provider and id out of a legacy import note", () => {
    expect(parseSentenceBankNote("From Tatoeba #42 (by hanako) · CC BY 2.0 FR")).toEqual({
      provider: "tatoeba",
      id: "42",
    });
    expect(parseSentenceBankNote("From Renshuu #2184")).toEqual({
      provider: "renshuu",
      id: "2184",
    });
    expect(parseSentenceBankNote("I got this from Tatoeba #42")).toBeNull();
    expect(parseSentenceBankNote(null)).toBeNull();
  });

  it("links to Tatoeba and has no page for Renshuu", () => {
    expect(sentenceBankUrl("tatoeba", "42")).toBe("https://tatoeba.org/en/sentences/show/42");
    expect(sentenceBankUrl("tatoeba", "../x")).toBeNull();
    expect(sentenceBankUrl("renshuu", "7")).toBeNull();
  });
});

describe("trust filters", () => {
  const kept = makeSentence({
    authorship: "published",
    sortState: "kept",
    sourceId: "page",
  });
  const unknown = makeSentence({
    authorship: null,
    sortState: "unsorted",
  });

  it("passes everything when nothing is selected", () => {
    expect(hasTrustFilter(NO_TRUST_FILTERS)).toBe(false);
    expect(matchesTrustFilters(unknown, NO_TRUST_FILTERS, sources)).toBe(true);
  });

  it("matches authorship, with `unknown` for unrecorded rows", () => {
    const by = (authorship: "published" | "unknown") => ({
      ...NO_TRUST_FILTERS,
      authorship,
    });
    expect(matchesTrustFilters(kept, by("published"), sources)).toBe(true);
    expect(matchesTrustFilters(unknown, by("published"), sources)).toBe(false);
    expect(matchesTrustFilters(unknown, by("unknown"), sources)).toBe(true);
  });

  it("matches the sorted state", () => {
    const unsorted = {
      ...NO_TRUST_FILTERS,
      sortState: "unsorted" as const,
    };
    expect(hasTrustFilter(unsorted)).toBe(true);
    expect(matchesTrustFilters(unknown, unsorted, sources)).toBe(true);
    expect(matchesTrustFilters(kept, unsorted, sources)).toBe(false);
  });

  it("matches text level on the inherited value", () => {
    const graded = {
      ...NO_TRUST_FILTERS,
      textLevel: "graded" as const,
    };
    expect(matchesTrustFilters(kept, graded, sources)).toBe(true);
    expect(matchesTrustFilters(unknown, graded, sources)).toBe(false);
    expect(
      matchesTrustFilters(
        unknown,
        {
          ...NO_TRUST_FILTERS,
          textLevel: "unknown",
        },
        undefined,
      ),
    ).toBe(true);
  });
});
