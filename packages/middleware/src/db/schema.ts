import type {
  AiLessonSection,
  AnswerSheetEntry,
  BookmarkSectionRef,
  ChunkCardFormat,
  CleanedBlocks,
  ContrastPair,
  CorrectionImportRef,
  CorrectionSource,
  DialogueLine,
  DrillMistake,
  DrillMistakeReasonRef,
  DrillReason,
  DrillSubcategory,
  DrillType,
  FuriToken,
  GrammarConstruction,
  GrammarExample,
  GrammarPointOrigin,
  GrammarPointStatus,
  GrammarRelation,
  GrammarResourceRef,
  KanjiStatus,
  LessonListeningNote,
  LessonHomeworkItem,
  LessonWordNote,
  LearningArea,
  ListeningEntry,
  MigakuCandidate,
  OcrBlock,
  PracticeGrammar,
  PracticePasses,
  PracticeWord,
  QuestionSheetGrid,
  QuestionSheetQuestion,
  ReadingLine,
  RenshuuWordStatus,
  RuleGroupStatus,
  SentenceMark,
  SentenceTermRef,
  ShadowingSegment,
  SourceGrammar,
  SourceVocab,
  TheoryDensity,
  TheoryEntryMode,
  VocabQueueState,
  Triage,
  WordNote,
  WritingCorrection,
  UnitRef,
} from "@sentence-bank/types";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import {
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Postgres `bytea` column mapped to a Node {@link Buffer}. */
const bytea = customType<{ data: Buffer }>({
  dataType() {
    return "bytea";
  },
});

/**
 * `sources` — a reusable taxonomy of where sentences come from (a book, show, article, …). Sentences
 * reference a source via `sentences.source_id`; the per-sentence location (page number, chapter) lives
 * on the sentence, not here, since one source spans many sentences.
 *
 * Sources nest through `parent_id`: a magazine, its issues, and the individual pages a few captures
 * each came from are all rows here, linked parent-to-child. Every tier keeps its own `url`, so the
 * magazine's site and one page's reader link coexist.
 */
export const sources = pgTable("sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** Free-text kind, e.g. "book", "show", "article", "podcast". */
  type: text("type"),
  author: text("author"),
  url: text("url"),
  notes: text("notes"),
  // Self-reference: null for a top-level source. `set null` (not cascade) so deleting a magazine
  // leaves its pages — and everything mined from them — standing as roots.
  parentId: uuid("parent_id").references((): AnyPgColumn => sources.id, {
    onDelete: "set null",
  }),
  // Graded for learners or native. Null inherits from the nearest ancestor that sets one, and a
  // source's sentences inherit it in turn (`sourceTextLevel` in `types/src/sentence-provenance.ts`).
  textLevel: text("text_level", {
    enum: ["graded", "native"],
  }),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type SourceRow = typeof sources.$inferSelect;
export type NewSourceRow = typeof sources.$inferInsert;

/**
 * `sentences` — every sentence in the app, discriminated by `kind`. What used to be three tables
 * (the bank, `my_sentences`, `practice_sentences`) merged into one: the core columns apply to every
 * kind, and the mine/practice facets are nullable columns that simply stay null where they don't
 * apply. `kind` says what the row is *for* — "bank" reference example, "mine" learner-written,
 * "practice" study card — and defaults to `bank` so pre-merge inserts stay correct.
 */
export const sentences = pgTable(
  "sentences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // What role this sentence plays. Free-text with the set constrained at the route layer, matching
    // the house style for enums (`target_kind`, `comprehension`).
    kind: text("kind", {
      enum: ["bank", "mine", "practice"],
    })
      .notNull()
      .default("bank"),
    text: text("text").notNull(),
    // Nullable: a sentence can be mined text-only and translated later. For mine-kind rows this is the
    // *intended* meaning — what the learner meant to say (see `actual_meaning`).
    translation: text("translation"),
    // Auto-generated furigana segmentation of `text` (ruby readings). Null until generated / for
    // non-Japanese text.
    reading: jsonb("reading").$type<FuriToken[]>(),
    // Error message from the last failed furigana generation, so the user knows it didn't run.
    readingError: text("reading_error"),
    language: text("language").notNull(),
    // Legacy free-text origin, kept for rows created before the `sources` taxonomy existed. New
    // sentences should reference `sourceId` instead; `source` remains a fallback label.
    source: text("source"),
    sourceId: uuid("source_id").references(() => sources.id, {
      onDelete: "set null",
    }),
    /* Trust — who produced the Japanese and whether the learner has sorted it. Separate from `kind`
     (the role); rules in `types/src/sentence-provenance.ts`. */
    // Who produced the Japanese. Null = nobody has said (never guessed).
    authorship: text("authorship", {
      enum: ["me", "published", "sentence_bank", "ai"],
    }),
    // Graded/native override for this sentence; null inherits the source's.
    textLevel: text("text_level", {
      enum: ["graded", "native"],
    }),
    // Whether the learner has looked at it: unsorted until kept or set aside.
    sortState: text("sort_state", {
      enum: ["unsorted", "kept", "set_aside"],
    })
      .notNull()
      .default("unsorted"),
    // The community sentence bank this was imported from, and the entry's id there.
    externalProvider: text("external_provider", {
      enum: ["tatoeba", "renshuu"],
    }),
    externalId: text("external_id"),
    // Per-sentence location within the source, e.g. "42", "p. 12–13", "ch. 3". Free-text on purpose.
    page: text("page"),
    notes: text("notes"),
    tags: text("tags"),
    // Structured taxonomy tags borrowed from the external bookmarks app (distinct from free-text
    // `tags`). Denormalized so display never needs a live bookmarks call. Null until any are attached.
    terms: jsonb("terms").$type<SentenceTermRef[]>(),
    // Ids into `themes` (TripTap's own taxonomy). jsonb with no FK, like culture `topic_ids`.
    themeIds: jsonb("theme_ids").$type<string[]>(),
    // The capture this was mined from, for traceability. Nulled (not deleted) if the capture is removed.
    captureId: uuid("capture_id").references((): AnyPgColumn => captures.id, {
      onDelete: "set null",
    }),
    // The Migaku/Anki import that created this row, so "Delete cards" removes only that import's rows
    // (never another import's that shared a deck name). Null for rows not created by an import, and for
    // legacy imported rows the backfill couldn't attribute; nulled if the import record is removed.
    migakuImportId: uuid("migaku_import_id").references((): AnyPgColumn => migakuImports.id, {
      onDelete: "set null",
    }),
    // The sentence this one was derived from: a practice card points at the bank sentence it was mined
    // from; a mine-kind row points at the practice card whose "Output" step produced it; a bank row
    // promoted from My Sentences points back at the original. The target row's `kind` disambiguates.
    derivedFromId: uuid("derived_from_id").references((): AnyPgColumn => sentences.id, {
      onDelete: "set null",
    }),
    // Manual ordering within a capture's created items. Null until the user reorders; rows then sort by
    // this ascending (nulls last, i.e. never-ordered/new sentences trail) with createdAt as tiebreaker.
    sortOrder: integer("sort_order"),
    // Media imported from a Migaku/Anki card, stored as object-storage keys (not blobs). Null when none.
    // Distinct from `sentence_images`, the inline-bytea screenshot side table.
    audioKey: text("audio_key"),
    audioMime: text("audio_mime"),
    imageKey: text("image_key"),
    imageMime: text("image_mime"),
    // Whether the learner judged this a good sentence to shadow (practise aloud): true = shadowable,
    // false = not (e.g. unnatural phrasing), null = not decided yet. See `effectiveShadowable` in
    // `types/src/shadowable.ts` for how an unset mine-kind row is read.
    shadowable: boolean("shadowable"),
    // Learner-produced text starts as "needs review". The DB default is false (safe for bank rows and
    // raw inserts); the service flips the default to true when creating mine/practice rows.
    needsCorrection: boolean("needs_correction").notNull().default(false),
    correction: text("correction"),
    /* Mine facet — sentences the learner wrote. */
    // The writing this sentence was promoted from (via a correction), or null.
    writingId: uuid("writing_id").references((): AnyPgColumn => writings.id, {
      onDelete: "set null",
    }),
    // The tutoring lesson this sentence was added from, or null.
    lessonId: uuid("lesson_id").references((): AnyPgColumn => lessons.id, {
      onDelete: "set null",
    }),
    // What the sentence, as written, actually says — the mismatch with `translation`.
    actualMeaning: text("actual_meaning"),
    // A prose note explaining the correction (e.g. from a tutoring lesson).
    explanation: text("explanation"),
    // Grammar-source tags this sentence used *incorrectly* (distinct from the neutral grammar tags in
    // `terms`); surfaced on the grammar note under "Used incorrectly here". Null until any are tagged.
    incorrectGrammarTerms: jsonb("incorrect_grammar_terms").$type<SentenceTermRef[]>(),
    // Why it was wrong — references into the shared Drill reason taxonomy. Null until any are tagged.
    reasons: jsonb("reasons").$type<DrillMistakeReasonRef[]>(),
    // Learner-marked correct/incorrect spans of `text` (offsets into the original). Null until any are made.
    marks: jsonb("marks").$type<SentenceMark[]>(),
    /* Practice facet — the study-card worksheet. */
    // The learner's own note on how to read the tricky parts (worksheet-style prose, not furigana).
    readingNote: text("reading_note"),
    // The single thing this sentence teaches (the "one target") and what kind it is. Free-text on
    // purpose; `target_kind` is constrained to a set at the route layer, not the DB.
    target: text("target"),
    targetKind: text("target_kind"),
    // How well the learner understands the sentence (Tofugu curation gate): "ready" | "studying" | "skip".
    // Free-text on purpose; the allowed set is validated at the route layer, not the DB. Null until assessed.
    comprehension: text("comprehension"),
    // The learner's pre-lookup guess at the meaning.
    guess: text("guess"),
    // Literal/structural gloss, recorded only when the structure surprised the learner.
    literal: text("literal"),
    // Politeness/register label, free-text (e.g. "casual (タメ口)").
    register: text("register"),
    nuance: text("nuance"),
    // Study breakdowns, embedded (never queried on their own). Null until the learner adds any.
    words: jsonb("words").$type<PracticeWord[]>(),
    grammar: jsonb("grammar").$type<PracticeGrammar[]>(),
    passes: jsonb("passes").$type<PracticePasses>(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  t => [
    index("sentences_terms_gin").using("gin", t.terms),
    index("sentences_incorrect_grammar_terms_gin").using("gin", t.incorrectGrammarTerms),
    index("sentences_kind_idx").on(t.kind),
  ],
);

export type SentenceRow = typeof sentences.$inferSelect;
export type NewSentenceRow = typeof sentences.$inferInsert;

/** `vocab` — standalone vocabulary bank (peer of `sentences`, distinct from AI-Lesson-scoped vocab). */
export const vocab = pgTable("vocab", {
  id: uuid("id").primaryKey().defaultRandom(),
  term: text("term").notNull(),
  reading: text("reading"),
  meaning: text("meaning"),
  language: text("language").notNull(),
  sourceId: uuid("source_id").references(() => sources.id, {
    onDelete: "set null",
  }),
  page: text("page"),
  tags: text("tags"),
  notes: text("notes"),
  // Starred vocab is surfaced as a practice reminder (e.g. the My Writing starred-practice panel).
  starred: boolean("starred").notNull().default(false),
  // The capture this was mined from, for traceability. Nulled (not deleted) if the capture is removed.
  captureId: uuid("capture_id").references((): AnyPgColumn => captures.id, {
    onDelete: "set null",
  }),
  // Media imported from a Migaku/Anki card, stored as object-storage keys (not blobs). Null when none.
  audioKey: text("audio_key"),
  audioMime: text("audio_mime"),
  imageKey: text("image_key"),
  imageMime: text("image_mime"),
  // The Migaku/Anki import that created this row (see `sentences.migaku_import_id`).
  migakuImportId: uuid("migaku_import_id").references((): AnyPgColumn => migakuImports.id, {
    onDelete: "set null",
  }),
  // The Renshuu queue (see `types/src/vocab-queue.ts`). Renshuu is where vocabulary is studied; a row
  // here is a word on its way there. `queue_state` is where it stands, `renshuu_status` is what the
  // last Renshuu lookup said (`not_found` = must be added there by hand).
  queueState: text("queue_state").$type<VocabQueueState>().notNull().default("queued"),
  renshuuStatus: text("renshuu_status").$type<RenshuuWordStatus>().notNull().default("unchecked"),
  renshuuWordId: text("renshuu_word_id"),
  renshuuCheckedAt: timestamp("renshuu_checked_at", {
    withTimezone: true,
  }),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type VocabRow = typeof vocab.$inferSelect;
export type NewVocabRow = typeof vocab.$inferInsert;

/**
 * `vocab_blocklist` — words the learner ejected from the queue as not worth studying. Every intake
 * (`offerWords`) checks it, so an ejected word can't be queued again from another source. `reading`
 * is `''` (not null) when the entry blocks the term under any reading, so the unique index holds.
 */
export const vocabBlocklist = pgTable(
  "vocab_blocklist",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    term: text("term").notNull(),
    reading: text("reading").notNull().default(""),
    reason: text("reason"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  t => [uniqueIndex("vocab_blocklist_term_reading_unique").on(t.term, t.reading)],
);

export type VocabBlocklistRow = typeof vocabBlocklist.$inferSelect;

/** `sentence_vocab` — many-to-many link: a sentence teaches vocab; a word has example sentences. */
export const sentenceVocab = pgTable(
  "sentence_vocab",
  {
    sentenceId: uuid("sentence_id")
      .notNull()
      .references(() => sentences.id, {
        onDelete: "cascade",
      }),
    vocabId: uuid("vocab_id")
      .notNull()
      .references(() => vocab.id, {
        onDelete: "cascade",
      }),
  },
  t => [
    primaryKey({
      columns: [t.sentenceId, t.vocabId],
    }),
  ],
);

export type SentenceVocabRow = typeof sentenceVocab.$inferSelect;

/**
 * `sentence_images` — an optional context screenshot attached to a sentence, stored inline (`bytea`)
 * in a side table so ordinary sentence reads never load the blob. One image per sentence (the
 * sentence id is the primary key); cascades when the sentence is deleted. Distinct from the
 * object-storage `image_key` on the row (Migaku-imported media).
 */
export const sentenceImages = pgTable("sentence_images", {
  sentenceId: uuid("sentence_id")
    .primaryKey()
    .references((): AnyPgColumn => sentences.id, {
      onDelete: "cascade",
    }),
  image: bytea("image").notNull(),
  imageMime: text("image_mime"),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type SentenceImageRow = typeof sentenceImages.$inferSelect;

/**
 * `writings` — free-form blocks the learner wrote themselves (a paragraph, a journal entry, several
 * sentences). Carries the intended `meaning` and `comments`, the vocab/grammar/general `terms` they
 * were targeting, a `ready_to_review` flag, and inline `corrections`. Each correction can be
 * "officially added" to My Sentences (see `my_sentences.writing_id`).
 */
export const writings = pgTable(
  "writings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The calendar day (YYYY-MM-DD) this writing was worked on, for grouping activity by day. */
    date: date("date", {
      mode: "string",
    }).notNull(),
    /** Optional learner-given name; null falls back to the date as the entry's label. */
    title: text("title"),
    text: text("text").notNull(),
    /** What the learner intended to say; null if none. */
    meaning: text("meaning"),
    /** Additional comments/notes; null if none. */
    comments: text("comments"),
    language: text("language").notNull(),
    readyToReview: boolean("ready_to_review").notNull().default(false),
    terms: jsonb("terms").$type<SentenceTermRef[]>(),
    corrections: jsonb("corrections").$type<WritingCorrection[]>(),
    /** Snapshot of the writing prompt this entry was started from; null if freeform. */
    promptTitle: text("prompt_title"),
    promptText: text("prompt_text"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  t => [index("writings_terms_gin").using("gin", t.terms)],
);

export type WritingRow = typeof writings.$inferSelect;
export type NewWritingRow = typeof writings.$inferInsert;

/**
 * `question_sheets` — reusable templates of textbook/worksheet questions with no answer key. A
 * `layout` of "list" uses the `questions` JSONB (each question, and each of its parts, is an
 * answerable slot); "grid" uses the `grid` JSONB (each row×column cell is a slot). `bookmark_id`
 * links the sheet to a specific bookmark from the Textbooks & Worksheets bookmarks channel;
 * `due_date` optionally surfaces the sheet on the homepage when it's coming up or overdue.
 */
export const questionSheets = pgTable(
  "question_sheets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    notes: text("notes"),
    page: text("page"),
    bookmarkId: text("bookmark_id"),
    bookmarkTitle: text("bookmark_title"),
    bookmarkUrl: text("bookmark_url"),
    // Specific sections of the linked bookmark (narrower references than the whole bookmark). Null until
    // any. The column keeps its legacy singular name "section" but now holds an array (backfilled from the
    // former single object by migration).
    sections: jsonb("section").$type<BookmarkSectionRef[]>(),
    dueDate: timestamp("due_date", {
      withTimezone: true,
    }),
    // The number the first list question is labelled with (default 1) — offsets positional slot numbering.
    firstQuestionNumber: integer("first_question_number").notNull().default(1),
    learningAreas: jsonb("learning_areas").$type<LearningArea[]>(),
    // Grammar-channel bookmark tags this sheet drills (same SentenceTermRef shape as sentences.terms),
    // so tagged sheets surface on the Grammar page. Null until any are attached.
    grammarTerms: jsonb("grammar_terms").$type<SentenceTermRef[]>(),
    // Opt-in for the Daily question: only sheets the learner has marked OK are served (default off).
    dailyQuestionEnabled: boolean("daily_question_enabled").notNull().default(false),
    layout: text("layout").notNull().default("list"),
    questions: jsonb("questions").$type<QuestionSheetQuestion[]>(),
    grid: jsonb("grid").$type<QuestionSheetGrid>(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  t => [index("question_sheets_grammar_terms_gin").using("gin", t.grammarTerms)],
);

export type QuestionSheetRow = typeof questionSheets.$inferSelect;
export type NewQuestionSheetRow = typeof questionSheets.$inferInsert;

/**
 * `answer_sheets` — one filled-in attempt at a {@link questionSheets question sheet}. Many answer
 * sheets may reference the same question sheet (the "reusable" part), so `question_sheet_id` carries
 * no uniqueness constraint; it uses `onDelete: "restrict"` so a question sheet can't be deleted while
 * answers exist. `entries` stores one record per answered slot, including inline correction fields.
 */
export const answerSheets = pgTable("answer_sheets", {
  id: uuid("id").primaryKey().defaultRandom(),
  questionSheetId: uuid("question_sheet_id")
    .notNull()
    .references((): AnyPgColumn => questionSheets.id, {
      onDelete: "restrict",
    }),
  title: text("title"),
  date: timestamp("date", {
    withTimezone: true,
  }),
  entries: jsonb("entries").$type<AnswerSheetEntry[]>(),
  /** Ids of top-level question parts hidden for this attempt (excluded from answering & scoring). */
  hiddenPartIds: jsonb("hidden_part_ids").$type<string[]>(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type AnswerSheetRow = typeof answerSheets.$inferSelect;
export type NewAnswerSheetRow = typeof answerSheets.$inferInsert;

/**
 * `listening_sessions` — a "Listen and Shadow" session: a YouTube video (usually one of the learner's
 * bookmarks) plus a running log of timestamped `entries` typed while it plays. The associated bookmark
 * is denormalized (id/title/url) so the view can render and deep-link without a live bookmarks call.
 */
export const listeningSessions = pgTable(
  "listening_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The calendar day (YYYY-MM-DD) this session happened, for grouping activity by day. */
    date: date("date", {
      mode: "string",
    }).notNull(),
    title: text("title").notNull(),
    videoUrl: text("video_url"),
    language: text("language").notNull(),
    bookmarkId: text("bookmark_id"),
    bookmarkTitle: text("bookmark_title"),
    bookmarkUrl: text("bookmark_url"),
    // A specific section of the linked bookmark (carries the timestamp so the player can scope to it).
    section: jsonb("section").$type<BookmarkSectionRef>(),
    entries: jsonb("entries").$type<ListeningEntry[]>(),
    // Passive listening (no note-taking): XP is earned per minute of `duration_minutes` instead of per note.
    passive: boolean("passive").notNull().default(false),
    durationMinutes: integer("duration_minutes").notNull().default(0),
    terms: jsonb("terms").$type<SentenceTermRef[]>(),
    // Learner-chosen area this session's XP feeds; null falls back to the feature's default area.
    learningArea: text("learning_area").$type<LearningArea>(),
    // When false the session earns no XP — sourced rather than produced work.
    countsTowardXp: boolean("counts_toward_xp").notNull().default(true),
    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  t => [index("listening_sessions_terms_gin").using("gin", t.terms)],
);

export type ListeningSessionRow = typeof listeningSessions.$inferSelect;
export type NewListeningSessionRow = typeof listeningSessions.$inferInsert;

/**
 * `dialogues` — a multi-speaker script rendered as a chat transcript. `script` is the raw pasted text
 * and the source of truth for the dialogue's structure; `lines` is its parsed form, kept in the row
 * because per-line furigana (generated on write) and translations (learner-entered) hang off it.
 * Re-parsing on a `script` edit preserves translations, so the two never drift apart.
 *
 * `counts_toward_xp` is off by default: a dialogue copied out of a textbook is *sourced*, not
 * produced, so it earns nothing until the learner marks it as their own writing.
 */
export const dialogues = pgTable("dialogues", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** The calendar day (YYYY-MM-DD) this dialogue belongs to, for grouping activity by day. */
  date: date("date", {
    mode: "string",
  }).notNull(),
  title: text("title").notNull(),
  language: text("language").notNull(),
  script: text("script").notNull(),
  lines: jsonb("lines").$type<DialogueLine[]>(),
  // The textbook/resource this dialogue came from, denormalized like `listening_sessions`.
  bookmarkId: text("bookmark_id"),
  bookmarkTitle: text("bookmark_title"),
  bookmarkUrl: text("bookmark_url"),
  // A specific section of the linked bookmark (e.g. the chapter the dialogue appears in).
  section: jsonb("section").$type<BookmarkSectionRef>(),
  // Extra speaker labels to render on the right, on top of the built-in "私"/"Me".
  selfSpeakers: jsonb("self_speakers").$type<string[]>(),
  countsTowardXp: boolean("counts_toward_xp").notNull().default(false),
  // Which area the XP credits when `counts_toward_xp` is on; null falls back to Speaking.
  learningArea: text("learning_area").$type<LearningArea>(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type DialogueRow = typeof dialogues.$inferSelect;
export type NewDialogueRow = typeof dialogues.$inferInsert;

/**
 * `shadowing_sessions` — a shadowing practice session: a YouTube video plus a list of `segments` that
 * the player loops automatically (`default_max_replays` times, with a `default_gap_ms` silent gap,
 * each segment optionally overriding those). Also carries the same timestamped `entries` as a
 * listening session. The associated bookmark is denormalized like `listening_sessions`.
 */
export const shadowingSessions = pgTable(
  "shadowing_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The calendar day (YYYY-MM-DD) this session happened, for grouping activity by day. */
    date: date("date", {
      mode: "string",
    }).notNull(),
    title: text("title").notNull(),
    videoUrl: text("video_url"),
    language: text("language").notNull(),
    bookmarkId: text("bookmark_id"),
    bookmarkTitle: text("bookmark_title"),
    bookmarkUrl: text("bookmark_url"),
    // A specific section of the linked bookmark (its timestamp can seed a segment / scope the player).
    section: jsonb("section").$type<BookmarkSectionRef>(),
    defaultMaxReplays: integer("default_max_replays").notNull().default(3),
    defaultGapMs: integer("default_gap_ms").notNull().default(0),
    // Total segment loops (playback passes) completed across all practice runs (XP: 0.25 each).
    completedLoops: integer("completed_loops").notNull().default(0),
    // Optional uploaded audio for the session, stored as an object-storage key (not a blob). Null when
    // the session plays a YouTube video instead. Enables waveform-based auto-segmentation.
    audioKey: text("audio_key"),
    audioMime: text("audio_mime"),
    segments: jsonb("segments").$type<ShadowingSegment[]>(),
    entries: jsonb("entries").$type<ListeningEntry[]>(),
    terms: jsonb("terms").$type<SentenceTermRef[]>(),
    // Learner-chosen area this session's XP feeds; null falls back to the feature's default area.
    learningArea: text("learning_area").$type<LearningArea>(),
    // When false the session earns no XP — sourced rather than produced work.
    countsTowardXp: boolean("counts_toward_xp").notNull().default(true),
    // The sentence list whose sentences serve as this session's practice script; null for ad-hoc
    // sessions. (Lazy reference: sentenceLists is declared later in this file.)
    sentenceListId: uuid("shadowing_list_id").references((): AnyPgColumn => sentenceLists.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  t => [index("shadowing_sessions_terms_gin").using("gin", t.terms)],
);

export type ShadowingSessionRow = typeof shadowingSessions.$inferSelect;
export type NewShadowingSessionRow = typeof shadowingSessions.$inferInsert;

/**
 * `reading_sessions` — a reading session: the learner works through a passage (from a taxonomy
 * `source` at some `page`), translating it either as one freeform block (`freeform_translation`) or
 * `line_by_line` (`lines`, each with its own translation/summary/correction). An optional whole-passage
 * `summary` covers the case where a literal translation isn't worth it. `word_notes` is a flat list of
 * words the learner was shaky on / didn't know, each optionally flagged for a flashcard list later.
 */
export const readingSessions = pgTable("reading_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** The calendar day (YYYY-MM-DD) this session happened, for grouping activity by day. */
  date: date("date", {
    mode: "string",
  }).notNull(),
  title: text("title").notNull(),
  language: text("language").notNull(),
  sourceId: uuid("source_id").references((): AnyPgColumn => sources.id, {
    onDelete: "set null",
  }),
  page: text("page"),
  mode: text("mode").notNull().default("freeform"),
  difficulty: text("difficulty"),
  // Passive session: XP is earned per minute read (then scaled by difficulty), not per translation.
  passive: boolean("passive").notNull().default(false),
  timeSpentMinutes: integer("time_spent_minutes").notNull().default(0),
  passage: text("passage"),
  freeformTranslation: text("freeform_translation"),
  freeformCorrection: text("freeform_correction"),
  freeformNote: text("freeform_note"),
  freeformVerdict: text("freeform_verdict"),
  summary: text("summary"),
  lines: jsonb("lines").$type<ReadingLine[]>(),
  wordNotes: jsonb("word_notes").$type<WordNote[]>(),
  // The bookmark resource this reading was based on (denormalized), and an optional specific section.
  bookmarkId: text("bookmark_id"),
  bookmarkTitle: text("bookmark_title"),
  bookmarkUrl: text("bookmark_url"),
  section: jsonb("section").$type<BookmarkSectionRef>(),
  // Learner-chosen area this session's XP feeds; null falls back to the feature's default area.
  learningArea: text("learning_area").$type<LearningArea>(),
  // When false the session earns no XP — sourced rather than produced work.
  countsTowardXp: boolean("counts_toward_xp").notNull().default(true),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type ReadingSessionRow = typeof readingSessions.$inferSelect;
export type NewReadingSessionRow = typeof readingSessions.$inferInsert;

/**
 * `tutors` — the person who ran a {@link lessons lesson}. A lightweight reference entity (name + notes)
 * that lessons associate with and can be filtered by.
 */
export const tutors = pgTable("tutors", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type TutorRow = typeof tutors.$inferSelect;
export type NewTutorRow = typeof tutors.$inferInsert;

/**
 * `shadowing_lists` — "Sentence Lists": named collections of sentences (any kind). Membership is
 * stored inline as one jsonb id array (many-to-many into the unified `sentences` table). The table
 * keeps its original name; shadowability is a per-sentence property (`sentences.shadowable`).
 */
export const sentenceLists = pgTable("shadowing_lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  notes: text("notes"),
  sentenceIds: jsonb("sentence_ids").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type SentenceListRow = typeof sentenceLists.$inferSelect;
export type NewSentenceListRow = typeof sentenceLists.$inferInsert;

/**
 * `grammar_notes` — a rich, personal write-up of a single grammar *usage*, keyed to one tag from the
 * Grammar Source (bookmarks "grammar" channel). `tag_id` is unique: one note per usage. Distinct usages
 * of the same surface form (topic は vs. contrastive は) are separate rows sharing a `title` but with
 * different `nuance`; the "other usages" cross-link is derived at read time from matching titles. The
 * jsonb columns (`constructions`/`relations`/`resources`) are denormalized like the sentence `terms`
 * column, and are coalesced to `[]` when mapped to the wire type.
 */
export const grammarNotes = pgTable("grammar_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  tagId: text("tag_id").notNull().unique(),
  tagName: text("tag_name").notNull(),
  title: text("title").notNull(),
  nuance: text("nuance"),
  summary: text("summary"),
  constructions: jsonb("constructions").$type<GrammarConstruction[]>(),
  relations: jsonb("relations").$type<GrammarRelation[]>(),
  resources: jsonb("resources").$type<GrammarResourceRef[]>(),
  // Starred grammar points are boosted by the Start Something suggestion ranking.
  starred: boolean("starred").notNull().default(false),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type GrammarNoteRow = typeof grammarNotes.$inferSelect;
export type NewGrammarNoteRow = typeof grammarNotes.$inferInsert;

/**
 * `grammar_points` — the **master grammar type**: one row per grammar usage, whether the learner
 * wrote it up (`grammar_notes`) or it arrived with an AI lesson (`ai_lesson_grammar`). Every row of
 * both source tables is copied in **keeping its id** (`origin` says which it was), so anything that
 * referenced a note or an AI-lesson pattern resolves here unchanged — there is no remap table.
 *
 * The source tables stay the write path until the readers move over; `services/grammar-points.ts`
 * re-syncs from them, and they are dropped only once that move is settled.
 *
 * `status` is what keeps AI output from reading as curated: notes arrive `settled`, AI-lesson
 * patterns arrive `new`, and the condensing pass folds a `new` point into a settled one (`merged`,
 * with `merged_into_id`), promotes it, or marks it `dropped`. Unlike `grammar_notes`, `tag_id` is
 * **not** unique — several uncondensed points may share a Grammar Source tag.
 */
export const grammarPoints = pgTable(
  "grammar_points",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    nuance: text("nuance"),
    summary: text("summary"),
    constructions: jsonb("constructions").$type<GrammarConstruction[]>(),
    relations: jsonb("relations").$type<GrammarRelation[]>(),
    resources: jsonb("resources").$type<GrammarResourceRef[]>(),
    examples: jsonb("examples").$type<GrammarExample[]>(),
    easyExamples: jsonb("easy_examples").$type<GrammarExample[]>(),
    starred: boolean("starred").notNull().default(false),
    tagId: text("tag_id"),
    tagName: text("tag_name"),
    // The matching grammar entry on renshuu.org, stored so it never has to be looked up again.
    renshuuGrammarId: text("renshuu_grammar_id"),
    // The sentence analyzer's rule for this point, when one exists — the join between "the analyzer
    // matched rule X" and the learner's write-up of it. Null for points no rule covers.
    ruleSlug: text("rule_slug"),
    origin: text("origin").$type<GrammarPointOrigin>().notNull(),
    status: text("status").$type<GrammarPointStatus>().notNull().default("new"),
    mergedIntoId: uuid("merged_into_id").references((): AnyPgColumn => grammarPoints.id, {
      onDelete: "set null",
    }),
    // Deliberately not a foreign key: deleting an AI lesson cascades its `ai_lesson_grammar` rows
    // away, but a point condensed out of it should outlive the lesson.
    aiLessonId: uuid("ai_lesson_id"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  t => [
    index("grammar_points_tag_id_idx").on(t.tagId),
    index("grammar_points_status_idx").on(t.status),
  ],
);

export type GrammarPointRow = typeof grammarPoints.$inferSelect;

/**
 * `lessons` — a tutoring session: a `date`, a single associated `tutor` (`onDelete: "set null"` so a
 * lesson survives its tutor's deletion), a running log of `listening_notes` (kana-capable, no
 * timestamps), a flat list of `word_notes` (every field optional), and `answer_sheet_ids` linking the
 * answer sheets worked through (denormalized id list; missing ids are ignored when resolving titles).
 */
export const lessons = pgTable("lessons", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title"),
  date: date("date", {
    mode: "string",
  }).notNull(),
  language: text("language").notNull(),
  tutorId: uuid("tutor_id").references((): AnyPgColumn => tutors.id, {
    onDelete: "set null",
  }),
  notes: text("notes"),
  listeningNotes: jsonb("listening_notes").$type<LessonListeningNote[]>(),
  wordNotes: jsonb("word_notes").$type<LessonWordNote[]>(),
  answerSheetIds: jsonb("answer_sheet_ids").$type<string[]>(),
  // Homework set in the lesson, each item optionally assigned to Library resources + sections.
  homework: jsonb("homework").$type<LessonHomeworkItem[]>(),
  // Tutoring-session length in minutes; earns per-minute XP across Speaking/Listening/Grammar.
  durationMinutes: integer("duration_minutes").notNull().default(0),
  // Learner-chosen area this session's XP feeds; null falls back to the feature's default area.
  learningArea: text("learning_area").$type<LearningArea>(),
  // When false the session earns no XP — sourced rather than produced work.
  countsTowardXp: boolean("counts_toward_xp").notNull().default(true),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type LessonRow = typeof lessons.$inferSelect;
export type NewLessonRow = typeof lessons.$inferInsert;

/**
 * `drill_reason_categories` — the reusable "Drill Buddy" mistake-reason taxonomy. Each row is one
 * top-level category (e.g. "Grammar"); its `subcategories` jsonb holds the nested subcategories and
 * their reasons. Drill-session mistakes reference these by id, so the taxonomy is shared across all
 * sessions and gives statistics stable buckets.
 */
export const drillReasonCategories = pgTable("drill_reason_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  subcategories: jsonb("subcategories").$type<DrillSubcategory[]>(),
  reasons: jsonb("reasons").$type<DrillReason[]>(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type DrillReasonCategoryRow = typeof drillReasonCategories.$inferSelect;
export type NewDrillReasonCategoryRow = typeof drillReasonCategories.$inferInsert;

/**
 * `drill_sessions` — a mistake-logging journal entry: a `date`, optional `title`/`notes`, and a flat
 * list of `mistakes` (each with what was gotten wrong, an optional correct answer, a reflection, and
 * references into the {@link drillReasonCategories} taxonomy). Standalone — not linked to lessons or
 * tutors.
 */
export const drillSessions = pgTable("drill_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  date: date("date", {
    mode: "string",
  }).notNull(),
  title: text("title"),
  notes: text("notes"),
  mistakes: jsonb("mistakes").$type<DrillMistake[]>(),
  // Questions attempted this session; editable on the Edit page and the session-view counter. XP per
  // question depends on `type`.
  questions: integer("questions").notNull().default(0),
  // Question format setting the per-question XP rate; null (legacy) scores as fill-in-the-blank.
  type: text("type").$type<DrillType>(),
  // The LearningArea this session's XP counts toward; null falls back to Grammar.
  learningArea: text("learning_area").$type<LearningArea>(),
  // The bookmark resource this drilling was based on (denormalized), and an optional specific section.
  bookmarkId: text("bookmark_id"),
  bookmarkTitle: text("bookmark_title"),
  bookmarkUrl: text("bookmark_url"),
  section: jsonb("section").$type<BookmarkSectionRef>(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type DrillSessionRow = typeof drillSessions.$inferSelect;
export type NewDrillSessionRow = typeof drillSessions.$inferInsert;

/**
 * `theory_sessions` — a logged "we learned more theory" study session, earning Grammar XP. XP comes
 * either from `pages` weighted by `density` ("pages" mode) or from a self-reported `word_count`
 * ("words" mode), plus `notes_count` self-reported notes (a little XP each). `notes` is an optional
 * freeform reflection and is not XP-bearing. Standalone — not linked to lessons or tutors.
 */
export const theorySessions = pgTable("theory_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  date: date("date", {
    mode: "string",
  }).notNull(),
  title: text("title"),
  // Whether XP is counted from pages+density or from word_count.
  entryMode: text("entry_mode").$type<TheoryEntryMode>().notNull().default("pages"),
  pages: integer("pages"),
  density: text("density").$type<TheoryDensity>(),
  wordCount: integer("word_count"),
  // Self-reported count of notes taken (XP-bearing).
  notesCount: integer("notes_count").notNull().default(0),
  notes: text("notes"),
  // The LearningArea this session's XP counts toward; null falls back to Grammar.
  learningArea: text("learning_area").$type<LearningArea>(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type TheorySessionRow = typeof theorySessions.$inferSelect;
export type NewTheorySessionRow = typeof theorySessions.$inferInsert;

/**
 * `writing_prompts` — reusable prompts the learner saves to spark a free-write. Each has an optional
 * short Japanese/English title (`title` / `title_en`), a Japanese prompt text (`text`), an optional
 * English prompt text (`text_en`), and a `difficulty` tag. When starting a My Writing entry the learner
 * can pick one; the chosen prompt is snapshotted onto the writing
 * (`writings.prompt_title` / `writings.prompt_text`).
 */
export const writingPrompts = pgTable("writing_prompts", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title"),
  titleEn: text("title_en"),
  text: text("text").notNull(),
  textEn: text("text_en"),
  difficulty: text("difficulty").notNull().default("Other"),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type WritingPromptRow = typeof writingPrompts.$inferSelect;
export type NewWritingPromptRow = typeof writingPrompts.$inferInsert;

/** `parse_templates` — saved capture-parsing templates the user can reuse. */
export const parseTemplates = pgTable("parse_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** Which type the template produces: "sentence" | "vocab". */
  target: text("target").notNull(),
  /** Template body with `{{field}}` tags. */
  body: text("body").notNull(),
  /** Item boundary mode: "fixed" (lines-per-item) | "blank" (blank-line separated). */
  boundary: text("boundary").notNull(),
  ignoreBlankLines: boolean("ignore_blank_lines").notNull().default(true),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type ParseTemplateRow = typeof parseTemplates.$inferSelect;
export type NewParseTemplateRow = typeof parseTemplates.$inferInsert;

/**
 * `captures` — a raw OCR scan saved as a first-class record (peer of AI Lessons). A capture holds the
 * extracted text, the per-block OCR detail, and the original image, so it can be parsed into
 * sentences later. It optionally references a `sources` taxonomy entry + page. The image is stored
 * inline as `bytea` and served from a dedicated endpoint, never inlined in JSON list/detail responses.
 */
export const captures = pgTable("captures", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title"),
  text: text("text").notNull(),
  // An optional user-edited, tidied-up copy of `text`. Null means "no cleaned copy yet"; the raw
  // OCR output in `text` is always preserved untouched.
  cleanedText: text("cleaned_text"),
  // Structured, editable cleanup of the OCR blocks (roles, grouping, ignored languages). Null until
  // the user first saves the Cleaned Blocks workbench.
  cleanedBlocks: jsonb("cleaned_blocks").$type<CleanedBlocks>(),
  blocks: jsonb("blocks").$type<OcrBlock[]>().notNull(),
  engines: jsonb("engines").$type<string[]>().notNull(),
  sourceId: uuid("source_id").references(() => sources.id, {
    onDelete: "set null",
  }),
  page: text("page"),
  notes: text("notes"),
  // Workflow state: "new" (unparsed) → "parsed" once sentences have been mined from it.
  status: text("status").notNull().default("new"),
  image: bytea("image"),
  imageMime: text("image_mime"),
  imageWidth: integer("image_width"),
  imageHeight: integer("image_height"),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type CaptureRow = typeof captures.$inferSelect;
export type NewCaptureRow = typeof captures.$inferInsert;

/**
 * `settings` — generic key/value store for server-side configuration edited at runtime (e.g. cloud
 * OCR API keys entered on the Settings page). Values are stored as plaintext text; treat rows as
 * secrets — never log them and never return raw values to the client.
 */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type SettingRow = typeof settings.$inferSelect;

/* ── AI Lessons ─────────────────────────────────────────────────────────────────────────────
 * An AI Lesson is the parent of five normalized child item types. Each child references
 * `ai_lessons.id` with ON DELETE CASCADE and carries an explicit `sort_order` so the authored array
 * order round-trips exactly. Intra-item lists (grammar examples, per-sentence breakdowns, culture
 * terms) live as JSONB on their parent row — they are never queried independently.
 */

/** `ai_lessons` — per-AI-Lesson header/footer chrome + metadata. */
export const aiLessons = pgTable("ai_lessons", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  eyebrow: text("eyebrow").notNull(),
  subtitle: text("subtitle").notNull(),
  scrollText: text("scroll_text").notNull(),
  footerText: text("footer_text").notNull(),
  targetLevel: text("target_level").notNull(),
  sourceUrl: text("source_url"),
  videoUrl: text("video_url"),
  sourceLabel: text("source_label"),
  /** Open-ended extra Markdown tabs (title + body), rendered on the single page after the built-ins. */
  sections: jsonb("sections").$type<AiLessonSection[]>(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

/** `ai_lesson_categories` — the vocab filter chips for an AI Lesson. */
export const aiLessonCategories = pgTable(
  "ai_lesson_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    aiLessonId: uuid("ai_lesson_id")
      .notNull()
      .references(() => aiLessons.id, {
        onDelete: "cascade",
      }),
    key: text("key").notNull(),
    jp: text("jp").notNull(),
    en: text("en").notNull(),
    icon: text("icon").notNull(),
    sortOrder: integer("sort_order").notNull(),
  },
  t => [uniqueIndex("ai_lesson_categories_ai_lesson_id_key_unique").on(t.aiLessonId, t.key)],
);

/** `ai_lesson_vocab` — flashcard vocabulary. */
export const aiLessonVocab = pgTable("ai_lesson_vocab", {
  id: uuid("id").primaryKey().defaultRandom(),
  aiLessonId: uuid("ai_lesson_id")
    .notNull()
    .references(() => aiLessons.id, {
      onDelete: "cascade",
    }),
  jp: text("jp").notNull(),
  yomi: text("yomi").notNull(),
  en: text("en").notNull(),
  // Optional simplified plain-Japanese (N4) definition, shown on the card back in easy mode.
  easyJp: text("easy_jp"),
  lvl: text("lvl").notNull(),
  cat: text("cat").notNull(),
  sortOrder: integer("sort_order").notNull(),
  // User annotation (not part of the import contract): Renshuu tracking.
  renshuuAdded: boolean("renshuu_added").notNull().default(false),
  renshuuList: text("renshuu_list"),
  // Starred for practice — surfaced as a reminder (e.g. the My Writing starred-practice panel).
  starred: boolean("starred").notNull().default(false),
});

/** `ai_lesson_grammar` — grammar patterns; examples embedded as JSONB. */
export const aiLessonGrammar = pgTable(
  "ai_lesson_grammar",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    aiLessonId: uuid("ai_lesson_id")
      .notNull()
      .references(() => aiLessons.id, {
        onDelete: "cascade",
      }),
    pat: text("pat").notNull(),
    gloss: text("gloss").notNull(),
    note: text("note").notNull(),
    examples: jsonb("examples").$type<GrammarExample[]>().notNull(),
    // Optional simpler (N4) examples shown when the reading-level toggle is easy; null when single-level.
    easyExamples: jsonb("easy_examples").$type<GrammarExample[]>(),
    sortOrder: integer("sort_order").notNull(),
    // App-set annotation (not part of the import contract): associated Grammar source tags.
    grammarTerms: jsonb("grammar_terms").$type<SentenceTermRef[]>(),
  },
  t => [index("ai_lesson_grammar_terms_gin").using("gin", t.grammarTerms)],
);

/** `ai_lesson_source_sentences` — real sentences with per-sentence breakdown (JSONB). */
export const aiLessonSourceSentences = pgTable(
  "ai_lesson_source_sentences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    aiLessonId: uuid("ai_lesson_id")
      .notNull()
      .references(() => aiLessons.id, {
        onDelete: "cascade",
      }),
    jp: text("jp").notNull(),
    en: text("en").notNull(),
    // `where` is a SQL reserved word — column is quoted, drizzle field is `whereText`.
    whereText: text("where").notNull(),
    url: text("url"),
    // Optional simplified (yasashii) restatement in easier Japanese, shown in easy mode.
    easyJp: text("easy_jp"),
    grammar: jsonb("grammar").$type<SourceGrammar[]>().notNull(),
    vocab: jsonb("vocab").$type<SourceVocab[]>().notNull(),
    sortOrder: integer("sort_order").notNull(),
    // App-set annotation (not part of the import contract): associated Grammar source tags.
    grammarTerms: jsonb("grammar_terms").$type<SentenceTermRef[]>(),
  },
  t => [index("ai_lesson_source_sentences_grammar_terms_gin").using("gin", t.grammarTerms)],
);

/** `ai_lesson_culture` — short cultural-context cards; terms embedded as JSONB. */
export const aiLessonCulture = pgTable("ai_lesson_culture", {
  id: uuid("id").primaryKey().defaultRandom(),
  aiLessonId: uuid("ai_lesson_id")
    .notNull()
    .references(() => aiLessons.id, {
      onDelete: "cascade",
    }),
  icon: text("icon").notNull(),
  jp: text("jp").notNull(),
  en: text("en").notNull(),
  body: text("body").notNull(),
  // Optional dual-level Japanese summary of the card (N4 / native), shown via the level toggle.
  summaryEasy: text("summary_easy"),
  summaryFull: text("summary_full"),
  terms: jsonb("terms").$type<string[]>().notNull(),
  sortOrder: integer("sort_order").notNull(),
  // App-set annotation (not part of the import contract): culture-topic ids.
  topicIds: jsonb("topic_ids").$type<string[]>(),
});

export type AiLessonRow = typeof aiLessons.$inferSelect;
export type NewAiLessonRow = typeof aiLessons.$inferInsert;
export type AiLessonCategoryRow = typeof aiLessonCategories.$inferSelect;
export type AiLessonVocabRow = typeof aiLessonVocab.$inferSelect;
export type AiLessonGrammarRow = typeof aiLessonGrammar.$inferSelect;
export type AiLessonSourceSentenceRow = typeof aiLessonSourceSentences.$inferSelect;
export type AiLessonCultureRow = typeof aiLessonCulture.$inferSelect;

/**
 * `culture_topics` — the flat, app-internal topic taxonomy (Food, Etiquette, …) that culture notes
 * and AI-lesson culture cards are filed under. Referenced by id from jsonb arrays (`topic_ids`)
 * with no FK — the drill-reasons precedent — so deleting a topic degrades gracefully at render
 * time instead of cascading.
 */
export const cultureTopics = pgTable("culture_topics", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

/**
 * `themes` — TripTap's own flat tag list for what an item is about (travel, work, food…): the second
 * tag dimension beside the bookmarks-app channels. Referenced by id from jsonb `theme_ids` arrays with
 * no FK, so deleting a theme degrades gracefully at render time.
 */
export const themes = pgTable("themes", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type ThemeRow = typeof themes.$inferSelect;

export type CultureTopicRow = typeof cultureTopics.$inferSelect;
export type NewCultureTopicRow = typeof cultureTopics.$inferInsert;

/**
 * `culture_notes` — user-authored short cultural notes, possibly a single sentence. Bilingual:
 * optional EN/JA bodies (at least one, enforced in the service — nullable columns can't express
 * it), optional jp/en headings, optional icon, vocab `terms` hover chips like
 * {@link aiLessonCulture}, and `topic_ids` into {@link cultureTopics}.
 */
export const cultureNotes = pgTable("culture_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  titleJp: text("title_jp"),
  titleEn: text("title_en"),
  bodyEn: text("body_en"),
  bodyJa: text("body_ja"),
  icon: text("icon"),
  terms: jsonb("terms").$type<string[]>().notNull(),
  topicIds: jsonb("topic_ids").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type CultureNoteRow = typeof cultureNotes.$inferSelect;
export type NewCultureNoteRow = typeof cultureNotes.$inferInsert;

/**
 * `migaku_imports` — a staged Migaku/Anki `.apkg` import awaiting review. The raw package is kept in
 * object storage (`apkgKey`) so per-card media can be extracted at commit time; `candidates` holds the
 * parsed cards. The row is discarded once committed or cancelled.
 */
export const migakuImports = pgTable("migaku_imports", {
  id: uuid("id").primaryKey().defaultRandom(),
  filename: text("filename").notNull(),
  // Deck name (parsed from the .apkg or derived from the filename); tagged onto created rows.
  deckName: text("deck_name"),
  // "parsed" = awaiting review; "committed" = promoted to sentences/vocab.
  status: text("status").notNull().default("parsed"),
  // Object-storage key of the uploaded `.apkg`; null after commit cleans it up.
  apkgKey: text("apkg_key"),
  candidates: jsonb("candidates").$type<MigakuCandidate[]>().notNull(),
  // Commit outcome, filled when status flips to "committed"; null while awaiting review.
  sentencesCreated: integer("sentences_created"),
  vocabCreated: integer("vocab_created"),
  skipped: integer("skipped"),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type MigakuImportRow = typeof migakuImports.$inferSelect;
export type NewMigakuImportRow = typeof migakuImports.$inferInsert;

/**
 * `corrections` — corrected learner output awaiting (or carrying) a triage verdict. Each row is one
 * (original, corrected) pair. `triage` is null while the correction sits in the Inbox; once triaged it
 * holds the bucket, the traversed question path, and (for rule gaps / register mistakes) the rule tag
 * or scene. Slips are deleted on triage rather than stored, so this table never accumulates the
 * attention-failure noise. `batch_id` groups one capture session and drives the per-batch volume cap.
 */
export const corrections = pgTable("corrections", {
  id: uuid("id").primaryKey().defaultRandom(),
  original: text("original").notNull(),
  // Null for a non-correction sentence added without a fix.
  corrected: text("corrected"),
  context: text("context"),
  correctorNote: text("corrector_note"),
  source: text("source").$type<CorrectionSource>().notNull().default("self"),
  // The tutoring lesson this came out of, if any; survives the lesson's deletion.
  lessonId: uuid("lesson_id").references((): AnyPgColumn => lessons.id, {
    onDelete: "set null",
  }),
  // Set when imported from an existing embedded correction (My Sentence / Writing / Answer Sheet).
  importedFrom: jsonb("imported_from").$type<CorrectionImportRef>(),
  // One capture session; groups the Inbox and bounds card production (spec §6 inv.2).
  batchId: uuid("batch_id").notNull().defaultRandom(),
  // The triage verdict; null while still in the Inbox.
  triage: jsonb("triage").$type<Triage>(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type CorrectionRow = typeof corrections.$inferSelect;
export type NewCorrectionRow = typeof corrections.$inferInsert;

/**
 * `rule_tags` — the global taxonomy of nameable grammar-error categories that recurring rule-gap
 * corrections group under. `key` is a stable slug primary key (what corrections reference via
 * `triage.ruleTagKey`). `grammar_tag_id` optionally links a tag to a Grammar Source tag
 * (`grammar_notes.tag_id`), which is what lets a grammar note surface its failure history.
 */
export const ruleTags = pgTable("rule_tags", {
  key: text("key").primaryKey(),
  label: text("label").notNull(),
  grammarTagId: text("grammar_tag_id"),
  grammarTagName: text("grammar_tag_name"),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type RuleTagRow = typeof ruleTags.$inferSelect;
export type NewRuleTagRow = typeof ruleTags.$inferInsert;

/**
 * `rule_groups` — the 4–6 minimal-contrast-pair artifact a recurring rule tag earns. `rule_tag_key`
 * is unique (one group per tag; a reappearing tag reactivates its group rather than duplicating it —
 * spec §6 inv.7). `items` are the contrast pairs (jsonb); `status` is an authoring lifecycle, not a
 * scheduler — Anki owns review after export.
 */
export const ruleGroups = pgTable("rule_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  ruleTagKey: text("rule_tag_key")
    .notNull()
    .unique()
    .references((): AnyPgColumn => ruleTags.key, {
      onDelete: "cascade",
    }),
  axis: text("axis").notNull(),
  status: text("status").$type<RuleGroupStatus>().notNull().default("proposed"),
  items: jsonb("items").$type<ContrastPair[]>().notNull(),
  seedCorrectionIds: jsonb("seed_correction_ids").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  exportedAt: timestamp("exported_at", {
    withTimezone: true,
  }),
  suspendedAt: timestamp("suspended_at", {
    withTimezone: true,
  }),
});

export type RuleGroupRow = typeof ruleGroups.$inferSelect;
export type NewRuleGroupRow = typeof ruleGroups.$inferInsert;

/**
 * `chunk_cards` — the single-chunk memorization card a collocation correction produces. `batch_id`
 * groups a capture session and bounds card production per batch (spec §6 inv.2). `wrong_form` keeps
 * the learner's incorrect form for the log only; it is never placed on a card face (spec §6 inv.3).
 */
export const chunkCards = pgTable("chunk_cards", {
  id: uuid("id").primaryKey().defaultRandom(),
  correctionId: uuid("correction_id").references((): AnyPgColumn => corrections.id, {
    onDelete: "set null",
  }),
  batchId: uuid("batch_id").notNull(),
  chunk: text("chunk").notNull(),
  gloss: text("gloss").notNull(),
  format: text("format").$type<ChunkCardFormat>().notNull(),
  prompt: text("prompt").notNull(),
  answer: text("answer").notNull(),
  // Log/analytics only — never rendered on a card face.
  wrongForm: text("wrong_form"),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  exportedAt: timestamp("exported_at", {
    withTimezone: true,
  }),
});

export type ChunkCardRow = typeof chunkCards.$inferSelect;
export type NewChunkCardRow = typeof chunkCards.$inferInsert;

/**
 * `kanji_status` — the learner's self-assigned progress on one character.
 *
 * The *only* persisted part of the Kanji feature. Occurrence counts, first/last-seen and the list of
 * items a character appears in are all derived by scanning the text-bearing tables on read (see
 * `services/kanji/`), the same way XP is derived rather than stored — so the numbers can never drift
 * from the corpus they describe.
 *
 * Keyed by the character itself rather than a surrogate uuid: a kanji *is* its own stable identity,
 * and there is nothing to reference it by id from.
 */
export const kanjiStatus = pgTable("kanji_status", {
  // A single Han code point.
  char: text("char").primaryKey(),
  // "new" | "learning" | "known". Free-text on purpose; the allowed set is validated at the route
  // layer, matching how `practice_sentences.comprehension` and `drill_sessions` handle their enums.
  status: text("status").$type<KanjiStatus>().notNull().default("new"),
  note: text("note"),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type KanjiStatusRow = typeof kanjiStatus.$inferSelect;
export type NewKanjiStatusRow = typeof kanjiStatus.$inferInsert;

/* ── Study API log ──────────────────────────────────────────────────────────────────────────
 * One row per call the LLM makes to the study API (`/api/study/*` and the bookmark reading-state
 * proxy), so the LLM log page can show exactly what was sent and returned. Pruned after 30 days.
 */
export const studyApiLog = pgTable(
  "study_api_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    query: text("query"),
    requestBody: jsonb("request_body"),
    responseBody: jsonb("response_body"),
    statusCode: integer("status_code").notNull(),
    durationMs: integer("duration_ms").notNull(),
  },
  table => [index("study_api_log_created_at_idx").on(table.createdAt)],
);

export type StudyApiLogRow = typeof studyApiLog.$inferSelect;

/**
 * One row per learning day for the study API's trend signals (the old daily script's Obsidian history).
 * Written by `GET /api/study/daily-options`: the due counts keep the day's **first** reading (the
 * morning load, before reviews bring it down); vocab counts and XP keep the latest.
 */
export const studyDailySnapshots = pgTable("study_daily_snapshots", {
  day: date("day", {
    mode: "string",
  }).primaryKey(),
  loadDue: integer("load_due"),
  renshuuDue: integer("renshuu_due"),
  todayVocab: integer("today_vocab"),
  totalVocab: integer("total_vocab"),
  /** XP is fractional (goal bonuses multiply it). */
  xp: doublePrecision("xp").notNull().default(0),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type StudyDailySnapshotRow = typeof studyDailySnapshots.$inferSelect;

/**
 * Study feedback (`POST /api/study/feedback`): one append-only row per "easy / i+1 / hard" rating of
 * a sentence. It is the source of truth for feedback-driven mastery: the i+1 profile folds these
 * events, in order, over the signals it derives on read (`services/study-feedback/`), so changing
 * the formula never needs a data migration. `units` records what the analyzer found in the sentence
 * at the time, so an event means the same thing even after the rules change.
 */
export const studyFeedback = pgTable(
  "study_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** `renshuu`, `tatoeba`, `bank`, `ai-lesson`, or `text` for a sentence with no stored home. */
    sentenceSource: text("sentence_source").notNull(),
    /** The external id or TripTap id, when there is one. */
    sentenceRef: text("sentence_ref"),
    sentenceText: text("sentence_text").notNull(),
    difficulty: text("difficulty", {
      enum: ["easy", "i+1", "hard"],
    }).notNull(),
    target: jsonb("target").$type<UnitRef | null>(),
    grammarPointId: uuid("grammar_point_id").references(() => grammarPoints.id, {
      onDelete: "set null",
    }),
    units: jsonb("units").$type<UnitRef[]>().notNull(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  table => [index("study_feedback_created_at_idx").on(table.createdAt)],
);

export type StudyFeedbackRow = typeof studyFeedback.$inferSelect;

/**
 * What Renshuu said about each word TripTap has looked up, cached as words are encountered: i+1
 * discovery and study feedback look up only the words they meet that the profile doesn't already
 * know, through `GET /v1/word/search` (`services/renshuu/word-cache.ts`), and store the answer here.
 * Renshuu is where vocab is studied, so a `studying` word is the i+1 profile's main word signal.
 * Read-only to Renshuu; an entry past its age is looked up again the next time it is met.
 */
export const renshuuWordCache = pgTable("renshuu_word_cache", {
  /** The looked-up word: a dictionary form, normalized. */
  term: text("term").primaryKey(),
  /** `studying` (in one of the learner's lists or schedules), `available`, or `not_found`. */
  status: text("status", {
    enum: ["studying", "available", "not_found"],
  }).notNull(),
  wordId: text("word_id"),
  checkedAt: timestamp("checked_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
});

export type RenshuuWordCacheRow = typeof renshuuWordCache.$inferSelect;
