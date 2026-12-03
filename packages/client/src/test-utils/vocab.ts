import type { Vocab } from "@sentence-bank/types";

/** A complete `Vocab` for tests: a freshly queued word, overridable per field. */
export function makeVocab(overrides: Partial<Vocab> = {}): Vocab {
  return {
    id: "v1",
    term: "猫",
    reading: "ねこ",
    meaning: "cat",
    language: "ja",
    sourceId: null,
    page: null,
    tags: null,
    notes: null,
    starred: false,
    captureId: null,
    hasAudio: false,
    hasImage: false,
    queueState: "queued",
    renshuuStatus: "unchecked",
    renshuuWordId: null,
    renshuuCheckedAt: null,
    createdAt: "2026-06-01T00:00:00.000Z",
    ...overrides,
  };
}
