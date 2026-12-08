import type { Vocab } from "@sentence-bank/types";

import { describe, expect, it } from "vitest";

import { makeVocab } from "@/test-utils/vocab";

import { parseVocabTab, splitQueue } from "./vocab-queue";

const word = (term: string, over: Partial<Vocab>) =>
  makeVocab({
    id: term,
    term,
    ...over,
  });

describe("vocab queue tabs", () => {
  it("files each word under exactly one tab", () => {
    const tabs = splitQueue([
      word("unchecked", {}),
      word("available", {
        renshuuStatus: "available",
      }),
      word("missing", {
        renshuuStatus: "not_found",
      }),
      word("done", {
        queueState: "added",
        renshuuStatus: "not_found",
      }),
      word("out", {
        queueState: "ejected",
      }),
    ]);
    expect(tabs["to-add"].map(w => w.term)).toEqual(["unchecked", "available"]);
    expect(tabs["not-in-renshuu"].map(w => w.term)).toEqual(["missing"]);
    expect(tabs.added.map(w => w.term)).toEqual(["done"]);
    expect(tabs.ejected.map(w => w.term)).toEqual(["out"]);
  });

  it("falls back to the first tab for an unknown ?tab=", () => {
    expect(parseVocabTab("ejected")).toBe("ejected");
    expect(parseVocabTab("nope")).toBe("to-add");
    expect(parseVocabTab(undefined)).toBe("to-add");
  });
});
