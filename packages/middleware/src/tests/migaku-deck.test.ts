import type { ImportedRowRef } from "@/services/migaku/deck";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deckNamesFromTags, deckTag, hasDeckTag } from "@sentence-bank/types";

import { deckNameFromFilename, planDeckDeletion } from "@/services/migaku/deck";

describe("deckNameFromFilename", () => {
  it("strips the .apkg extension", () => {
    assert.equal(deckNameFromFilename("Japanese N5.apkg"), "Japanese N5");
  });

  it("strips a .zip extension case-insensitively", () => {
    assert.equal(deckNameFromFilename("Core2k.ZIP"), "Core2k");
  });

  it("falls back to a placeholder for an empty name", () => {
    assert.equal(deckNameFromFilename(".apkg"), "Imported deck");
  });
});

describe("deck tag helpers", () => {
  it("builds a prefixed tag and strips commas from the name", () => {
    assert.equal(deckTag("Japanese N5"), "deck:Japanese N5");
    assert.equal(deckTag("a, b"), "deck:a  b");
  });

  it("extracts deck names from a mixed tag string", () => {
    assert.deepEqual(deckNamesFromTags("migaku, deck:Japanese N5, n5"), ["Japanese N5"]);
  });

  it("returns no deck names when there are none", () => {
    assert.deepEqual(deckNamesFromTags("migaku, n5"), []);
    assert.deepEqual(deckNamesFromTags(null), []);
  });

  it("matches a deck tag regardless of surrounding tags", () => {
    assert.equal(hasDeckTag("migaku, deck:Japanese N5", "Japanese N5"), true);
    assert.equal(hasDeckTag("migaku, deck:Japanese N5", "Core2k"), false);
    assert.equal(hasDeckTag(null, "Japanese N5"), false);
  });
});

describe("planDeckDeletion", () => {
  const mine = "import-a";
  const other = "import-b";
  const rows: ImportedRowRef[] = [
    {
      id: "own-1",
      tags: "migaku, deck:Core",
      migakuImportId: mine,
    },
    {
      id: "own-retagged",
      tags: "edited by hand",
      migakuImportId: mine,
    },
    {
      id: "other-same-deck",
      tags: "migaku, deck:Core",
      migakuImportId: other,
    },
    {
      id: "legacy-same-deck",
      tags: "deck:Core",
      migakuImportId: null,
    },
    {
      id: "legacy-other-deck",
      tags: "deck:Kaishi",
      migakuImportId: null,
    },
    {
      id: "manual",
      tags: null,
      migakuImportId: null,
    },
  ];

  it("deletes only the rows stamped with this import, even when another import shares the deck name", () => {
    const plan = planDeckDeletion(rows, mine, "Core");
    assert.deepEqual(plan.deleteIds, ["own-1", "own-retagged"]);
    assert.ok(!plan.deleteIds.includes("other-same-deck"));
  });

  it("keeps and reports deck-tagged legacy rows instead of deleting them", () => {
    const plan = planDeckDeletion(rows, mine, "Core");
    assert.deepEqual(plan.legacyKeptIds, ["legacy-same-deck"]);
    assert.ok(!plan.deleteIds.includes("legacy-same-deck"));
  });

  it("leaves the other import's rows for that import's own delete", () => {
    const plan = planDeckDeletion(rows, other, "Core");
    assert.deepEqual(plan.deleteIds, ["other-same-deck"]);
    assert.deepEqual(plan.legacyKeptIds, ["legacy-same-deck"]);
  });
});
