import type { Vocab } from "@sentence-bank/types";

import { vocabQueueTab } from "@sentence-bank/types";

/** The Vocabulary page's tabs: the four queue states, then the read-only AI-lesson words. */
export const VOCAB_TABS = ["to-add", "not-in-renshuu", "added", "ejected", "lessons"] as const;
export type VocabTab = (typeof VOCAB_TABS)[number];

export function parseVocabTab(value: unknown): VocabTab {
  return VOCAB_TABS.includes(value as VocabTab) ? (value as VocabTab) : "to-add";
}

/** Which tab a vocab row shows under. */
export function tabOf(word: Vocab): Exclude<VocabTab, "lessons"> {
  return vocabQueueTab(word) ?? (word.queueState === "ejected" ? "ejected" : "added");
}

/** The queue split into its tabs, preserving list order within each. */
export function splitQueue(words: Vocab[]): Record<Exclude<VocabTab, "lessons">, Vocab[]> {
  const tabs: Record<Exclude<VocabTab, "lessons">, Vocab[]> = {
    "to-add": [],
    "not-in-renshuu": [],
    "added": [],
    "ejected": [],
  };
  for (const word of words) tabs[tabOf(word)].push(word);
  return tabs;
}
