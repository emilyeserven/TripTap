import type { XpGrant } from "@/services/xp";
import type { DialogueLine, ReadingLine } from "@sentence-bank/types";

import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_XP_RATES } from "@sentence-bank/types";

import { buildApp } from "@/app";
import { parseXpRateOverrides } from "@/services/settings";
import {
  applyGoalBonus,
  bookExercisesXp,
  ceilToQuarter,
  correctionTriageXp,
  countSentences,
  dialoguesXp,
  drillXp,
  isFilledWordNote,
  lessonXp,
  listeningXp,
  practicePassXp,
  readingXp,
  shadowingXp,
  summarizeGrants,
  theoryStudyXp,
  writingXp,
} from "@/services/xp";

const NOW = new Date("2026-07-20T12:00:00Z");
const RECENT = new Date("2026-07-19T12:00:00Z");
const OLD = new Date("2026-01-01T12:00:00Z");

test("countSentences splits on Japanese and latin terminators and newlines", () => {
  assert.equal(countSentences("今日は暑い。明日も暑い！本当？"), 3);
  assert.equal(countSentences("One sentence\nAnother line"), 2);
  assert.equal(countSentences("  終わり。  "), 1);
  // A block with no terminators still counts as one sentence.
  assert.equal(countSentences("句読点なし"), 1);
  assert.equal(countSentences(""), 0);
  assert.equal(countSentences(null), 0);
  assert.equal(countSentences("。。。"), 0);
});

test("readingXp counts a verified translated line at 2xp and only banked word notes at 1xp", () => {
  const grants = readingXp([
    {
      id: "r1",
      title: "Reading 1",
      mode: "line-by-line",
      difficulty: null,
      passive: false,
      timeSpentMinutes: 0,
      freeformTranslation: null,
      freeformCorrection: null,
      freeformNote: null,
      freeformVerdict: null,
      date: "2026-07-19",
      lines: [
        {
          id: "l1",
          text: "a",
          translation: "A",
          summaryOnly: false,
          correction: null,
          note: null,
          // Self-assessed correct → full credit.
          verdict: "correct",
          needsCorrection: false,
          grammarTerms: null,
        },
        {
          id: "l2",
          text: "b",
          translation: null,
          summaryOnly: false,
          correction: null,
          note: null,
          verdict: null,
          needsCorrection: true,
          grammarTerms: null,
        },
        {
          id: "l3",
          text: "c",
          translation: "  ",
          summaryOnly: false,
          correction: null,
          note: null,
          verdict: null,
          needsCorrection: true,
          grammarTerms: null,
        },
      ],
      wordNotes: [
        {
          id: "w1",
          word: "暑い",
          reading: "あつい",
          meaning: "hot",
          status: "shaky",
          flashcard: false,
          flashcardMadeAt: null,
          // Banked — the learner wrote a sentence from it, so it earns XP.
          mySentenceId: "ms1",
        },
        {
          id: "w2",
          word: "涼しい",
          reading: "すずしい",
          meaning: "cool",
          status: "unknown",
          flashcard: false,
          flashcardMadeAt: null,
          // No sentence yet — earns nothing.
          mySentenceId: null,
        },
      ],
      createdAt: RECENT,
    },
  ]);
  assert.equal(grants.length, 1);
  assert.equal(grants[0].area, "Reading");
  // One translated line (2) + one banked word note (1); blank translation and the un-banked note skip.
  assert.equal(grants[0].xp, 3);
});

test("readingXp counts a verified freeform translation by sentence", () => {
  const grants = readingXp([
    {
      id: "r1",
      title: "Reading 1",
      mode: "freeform",
      difficulty: null,
      passive: false,
      timeSpentMinutes: 0,
      freeformTranslation: "First. Second。",
      // A reference translation → full credit for both sentences.
      freeformCorrection: "First reference. Second reference.",
      freeformNote: null,
      freeformVerdict: null,
      date: "2026-07-19",
      lines: null,
      wordNotes: null,
      createdAt: RECENT,
    },
  ]);
  assert.equal(grants[0].xp, 4);
});

test("readingXp gives half credit to un-verified translations (no correct verdict, no reference)", () => {
  const line = (id: string, over: Partial<ReadingLine>): ReadingLine => ({
    id,
    text: id,
    translation: "T",
    summaryOnly: false,
    correction: null,
    note: null,
    verdict: null,
    needsCorrection: false,
    grammarTerms: null,
    ...over,
  });
  const grants = readingXp([
    {
      id: "r1",
      title: "Reading 1",
      mode: "line-by-line",
      difficulty: null,
      passive: false,
      timeSpentMinutes: 0,
      freeformTranslation: null,
      freeformCorrection: null,
      freeformNote: null,
      freeformVerdict: null,
      date: "2026-07-19",
      lines: [
        // Unassessed → partial (1).
        line("l1", {}),
        // Marked incorrect but no reference/comment → partial (1).
        line("l2", {
          verdict: "incorrect",
        }),
        // Marked incorrect but reference recorded → full (2).
        line("l3", {
          verdict: "incorrect",
          correction: "the fix",
        }),
      ],
      wordNotes: null,
      createdAt: RECENT,
    },
  ]);
  // 1 (unassessed) + 1 (incorrect, no ref) + 2 (incorrect but corrected) = 4.
  assert.equal(grants[0].xp, 4);
});

test("readingXp scales the whole session by its difficulty modifier", () => {
  // A verified freeform sentence is worth 2 at medium; scale by each difficulty.
  const at = (difficulty: string | null) =>
    readingXp([
      {
        id: "r1",
        title: "R",
        mode: "freeform",
        difficulty,
        passive: false,
        timeSpentMinutes: 0,
        freeformTranslation: "One.",
        freeformCorrection: "One reference.",
        freeformNote: null,
        freeformVerdict: null,
        lines: null,
        wordNotes: null,
        date: "2026-07-19",
        createdAt: RECENT,
      },
    ])[0]?.xp ?? 0;
  assert.equal(at("very-easy"), 0.5); // 2 × 0.25
  assert.equal(at("easy"), 1); //        2 × 0.5
  assert.equal(at("medium"), 2); //      2 × 1
  assert.equal(at("hard"), 2.5); //      2 × 1.25
  assert.equal(at(null), 2); //          unset → medium
});

test("readingXp scores a passive session by the minute, scaled by difficulty", () => {
  const at = (difficulty: string | null, timeSpentMinutes: number) =>
    readingXp([
      {
        id: "r1",
        title: "Passive read",
        mode: "freeform",
        difficulty,
        passive: true,
        timeSpentMinutes,
        // Translation content is ignored for a passive session.
        freeformTranslation: "Should not count.",
        freeformCorrection: "Ref.",
        freeformNote: null,
        freeformVerdict: null,
        lines: null,
        wordNotes: null,
        date: "2026-07-19",
        createdAt: RECENT,
      },
    ])[0]?.xp ?? 0;
  // 20 min × 0.5/min = 10 base, then scaled by difficulty.
  assert.equal(at("medium", 20), 10); //   10 × 1
  assert.equal(at("hard", 20), 12.5); //   10 × 1.25
  assert.equal(at("easy", 20), 5); //      10 × 0.5
  assert.equal(at(null, 20), 10); //       unset → medium
  // No minutes → no XP (grant is dropped).
  assert.equal(at("medium", 0), 0);
});

test("writingXp counts sentences and corrections, skipping promoted my-sentences", () => {
  const grants = writingXp(
    [
      {
        id: "w1",
        text: "一文目。二文目。",
        date: "2026-07-19",
        corrections: [
          {
            id: "c1",
            original: "一文目。",
            corrected: "一文目です。",
            note: null,
            marks: null,
            mySentenceId: "ms1",
          },
        ],
        createdAt: RECENT,
      },
    ],
    [
      // Promoted from the writing above — must not double-count.
      {
        id: "ms1",
        writingId: "w1",
        correction: "一文目です。",
        createdAt: RECENT,
      },
      // Standalone corrected sentence: 1 (sentence) + 1 (correction).
      {
        id: "ms2",
        writingId: null,
        correction: "直した。",
        createdAt: RECENT,
      },
      // Standalone uncorrected sentence: 1.
      {
        id: "ms3",
        writingId: null,
        correction: null,
        createdAt: RECENT,
      },
    ],
  );
  const total = grants.reduce((sum, g) => sum + g.xp, 0);
  // Writing: 2 sentences + 1 correction = 3; my-sentences: 2 + 1 = 3.
  assert.equal(total, 6);
  assert.ok(grants.every(g => g.area === "Writing"));
});

test("bookExercisesXp splits sheet XP across areas and rates grid entries at 0.25", () => {
  const sheets = [
    {
      id: "s1",
      title: "Sheet 1",
      layout: "list",
      learningAreas: ["Reading", "Grammar"] as ("Reading" | "Grammar")[],
      createdAt: RECENT,
    },
    {
      id: "s2",
      title: "Sheet 2",
      layout: "grid",
      learningAreas: null,
      createdAt: RECENT,
    },
  ];
  const answers = [
    {
      id: "a1",
      title: null,
      questionSheetId: "s1",
      date: RECENT,
      updatedAt: RECENT,
      entries: [
        {
          slotId: "q1",
          value: "a",
          correct: true,
          correction: null,
          reasoning: null,
          intendedMeaning: null,
          actualMeaning: null,
          marks: null,
        },
        {
          slotId: "q2",
          value: "b",
          correct: null,
          correction: null,
          reasoning: null,
          intendedMeaning: null,
          actualMeaning: null,
          marks: null,
        },
      ],
      createdAt: RECENT,
    },
    {
      id: "a2",
      title: null,
      questionSheetId: "s2",
      date: RECENT,
      updatedAt: RECENT,
      entries: [
        {
          slotId: "r1c1",
          value: "x",
          correct: null,
          correction: null,
          reasoning: null,
          intendedMeaning: null,
          actualMeaning: null,
          marks: null,
        },
      ],
      createdAt: RECENT,
    },
    // Orphaned answer sheet (its sheet was deleted) falls back to Grammar at the list rate.
    {
      id: "a3",
      title: null,
      questionSheetId: "gone",
      date: null,
      updatedAt: RECENT,
      entries: [
        {
          slotId: "q1",
          value: "y",
          correct: null,
          correction: null,
          reasoning: null,
          intendedMeaning: null,
          actualMeaning: null,
          marks: null,
        },
      ],
      createdAt: RECENT,
    },
  ];
  const grants = bookExercisesXp(sheets, answers);
  const byArea = new Map<string, number>();
  for (const g of grants) byArea.set(g.area, (byArea.get(g.area) ?? 0) + g.xp);
  // s1 authored: 5 split → 2.5 each; s1 answers: 2 entries × 2 = 4 split → 2 each.
  assert.equal(byArea.get("Reading"), 4.5);
  // s2 authored (no areas → Grammar): 5; s2 answers: 1 × 0.25; orphan: 1 × 2.
  assert.equal(byArea.get("Grammar"), 2.5 + 2 + 5 + 0.25 + 2);
});

test("bookExercisesXp credits answering to the attempt date, not when the sheet was created", () => {
  const sheets = [
    {
      id: "s1",
      title: "Sheet 1",
      layout: "list",
      learningAreas: ["Grammar"] as "Grammar"[],
      createdAt: OLD,
    },
  ];
  const answers = [
    {
      id: "a1",
      title: null,
      questionSheetId: "s1",
      entries: [
        {
          slotId: "q1",
          value: "a",
          correct: null,
          correction: null,
          reasoning: null,
          intendedMeaning: null,
          actualMeaning: null,
          marks: null,
        },
      ],
      // Created long ago (empty), but worked on / dated recently.
      date: new Date("2026-07-19T00:00:00Z"),
      createdAt: OLD,
      updatedAt: RECENT,
    },
  ];
  const answered = bookExercisesXp(sheets, answers).filter(
    g => g.feature === "bookExercises" && g.sourceId === "a1",
  );
  assert.equal(answered.length, 1);
  // The grant lands on the attempt's date (as a calendar day), not the old creation day.
  assert.equal(answered[0].dateOnly, "2026-07-19");
  assert.equal(answered[0].at.getTime(), new Date("2026-07-19T00:00:00Z").getTime());
});

test("bookExercisesXp falls back to the last-edited time when the attempt is undated", () => {
  const sheets = [
    {
      id: "s1",
      title: "Sheet 1",
      layout: "list",
      learningAreas: ["Grammar"] as "Grammar"[],
      createdAt: OLD,
    },
  ];
  const answers = [
    {
      id: "a1",
      title: null,
      questionSheetId: "s1",
      entries: [
        {
          slotId: "q1",
          value: "a",
          correct: null,
          correction: null,
          reasoning: null,
          intendedMeaning: null,
          actualMeaning: null,
          marks: null,
        },
      ],
      date: null,
      createdAt: OLD,
      updatedAt: RECENT,
    },
  ];
  const [grant] = bookExercisesXp(sheets, answers).filter(g => g.sourceId === "a1");
  // No date → use updatedAt for `at`, and leave dateOnly unset so the summary derives the local day.
  assert.equal(grant.at.getTime(), RECENT.getTime());
  assert.equal(grant.dateOnly, undefined);
});

test("listening, shadowing, and drill XP use their per-unit rates", () => {
  const listening = listeningXp([
    {
      id: "ls1",
      title: "Listening 1",
      date: "2026-07-19",
      entries: [
        {
          id: "e1",
          text: "a",
          timestampMs: 0,
          mode: "submit",
          source: "video",
        },
        {
          id: "e2",
          text: "b",
          timestampMs: 5,
          mode: "submit",
          source: "video",
        },
      ],
      passive: false,
      durationMinutes: 0,
      createdAt: RECENT,
    },
  ]);
  assert.equal(listening[0].xp, 2);
  assert.equal(listening[0].area, "Listening");

  // A passive session scores by the minute (0.5 each), ignoring notes.
  const passive = listeningXp([
    {
      id: "ls2",
      title: "Listening 2",
      date: "2026-07-19",
      entries: null,
      passive: true,
      durationMinutes: 45,
      createdAt: RECENT,
    },
  ]);
  assert.equal(passive[0].xp, 22.5);
  assert.equal(passive[0].area, "Listening");
  assert.equal(passive[0].feature, "listening");

  const shadowing = shadowingXp([
    {
      id: "sh1",
      title: "Shadowing 1",
      date: "2026-07-19",
      completedLoops: 8,
      createdAt: RECENT,
    },
  ]);
  assert.equal(shadowing[0].xp, 2);
  assert.equal(shadowing[0].area, "Speaking");

  const drills = drillXp([
    {
      id: "d1",
      title: "Drill 1",
      date: "2026-07-19",
      questions: 4,
      type: "fill-in-the-blank",
      learningArea: "Vocabulary",
      mistakes: null,
    },
    {
      id: "d2",
      title: null,
      date: "2026-07-19",
      questions: 4,
      type: null,
      learningArea: null,
      mistakes: null,
    },
    {
      id: "d3",
      title: "Quiz",
      date: "2026-07-19",
      questions: 4,
      type: "multiple-choice",
      learningArea: "Vocabulary",
      mistakes: null,
    },
  ]);
  // Fill-in-the-blank scores 0.25/question; a null (legacy) type scores at the same rate.
  assert.equal(drills[0].xp, 1);
  assert.equal(drills[0].area, "Vocabulary");
  // No area chosen falls back to Grammar.
  assert.equal(drills[1].area, "Grammar");
  assert.equal(drills[1].xp, 1);
  // Multiple-choice scores the lower 0.1/question rate.
  assert.equal(drills[2].xp, 0.4);
});

test("drillXp penalizes each mistake and regains it once corrected", () => {
  const [grant] = drillXp([
    {
      id: "dm",
      title: "Mistakes only",
      date: "2026-07-19",
      questions: 0,
      type: "fill-in-the-blank",
      learningArea: "Grammar",
      mistakes: [
        // Uncorrected (no answer) → −0.1.
        {
          id: "m1",
          question: "食べる potential?",
          prompt: "",
          correctAnswer: null,
          reflection: null,
          reasons: [],
        },
        // Has an answer but no reason → still uncorrected, −0.1.
        {
          id: "m2",
          question: "〜ば vs 〜たら",
          prompt: "",
          correctAnswer: "conditional nuance",
          reflection: null,
          reasons: [],
        },
        // Correct answer + a reason → regained, net 0.
        {
          id: "m3",
          question: "は vs が",
          prompt: "",
          correctAnswer: "topic vs subject",
          reflection: null,
          reasons: [
            {
              categoryId: "c1",
            },
          ],
        },
      ],
    },
  ]);
  // A mistakes-only session still grants (guard relaxed): −0.1 −0.1 + 0 = −0.2 (float-tolerant).
  assert.ok(Math.abs(grant.xp - -0.2) < 1e-9, `expected ~-0.2, got ${grant.xp}`);
  assert.equal(grant.area, "Grammar");
});

test("lessonXp splits lines to Listening and filled word notes to Vocabulary", () => {
  const grants = lessonXp([
    {
      date: "2026-07-19",
      listeningNotes: [
        {
          id: "n1",
          text: "line one",
        },
        {
          id: "n2",
          text: "line two",
        },
      ],
      wordNotes: [
        {
          id: "w1",
          word: "犬",
          reading: "いぬ",
          meaning: "dog",
          notes: null,
          status: "shaky",
          flashcard: false,
        },
        // Missing meaning → not fully filled out.
        {
          id: "w2",
          word: "猫",
          reading: "ねこ",
          meaning: null,
          notes: null,
          status: "unknown",
          flashcard: false,
        },
      ],
      durationMinutes: 0,
      createdAt: RECENT,
    } as never,
  ]);
  const listening = grants.find(g => g.area === "Listening");
  const vocab = grants.find(g => g.area === "Vocabulary");
  assert.equal(listening?.xp, 2);
  assert.equal(vocab?.xp, 0.5);
});

test("lessonXp awards per-minute XP to Speaking, Listening, and Grammar", () => {
  const grants = lessonXp([
    {
      id: "l1",
      title: "Tutoring",
      date: "2026-07-19",
      listeningNotes: null,
      wordNotes: null,
      durationMinutes: 60,
    },
  ]);
  // 60 minutes × 0.25 = 15 XP toward each of the three areas.
  for (const area of ["Speaking", "Listening", "Grammar"] as const) {
    assert.equal(grants.find(g => g.area === area)?.xp, 15);
  }
  // No Vocabulary grant when there are no filled word notes.
  assert.equal(
    grants.find(g => g.area === "Vocabulary"),
    undefined,
  );
});

test("isFilledWordNote requires word, reading, and meaning", () => {
  const base = {
    id: "w",
    notes: null,
    status: "shaky" as const,
    flashcard: false,
    flashcardMadeAt: null,
  };
  assert.ok(
    isFilledWordNote({
      ...base,
      word: "犬",
      reading: "いぬ",
      meaning: "dog",
    }),
  );
  assert.ok(
    !isFilledWordNote({
      ...base,
      word: "犬",
      reading: " ",
      meaning: "dog",
    }),
  );
  assert.ok(
    !isFilledWordNote({
      ...base,
      word: null,
      reading: "いぬ",
      meaning: "dog",
    }),
  );
});

test("summarizeGrants zero-fills all six areas and windows recent XP", () => {
  const summary = summarizeGrants(
    [
      {
        area: "Reading",
        feature: "reading",
        xp: 3,
        at: RECENT,
      },
      {
        area: "Reading",
        feature: "bookExercises",
        xp: 1,
        at: OLD,
      },
      {
        area: "Speaking",
        feature: "shadowing",
        xp: 0.25,
        at: OLD,
      },
    ],
    7,
    NOW,
  );
  assert.equal(summary.areas.length, 6);
  assert.equal(summary.totalXp, 4.25);
  const reading = summary.areas.find(a => a.area === "Reading");
  assert.equal(reading?.xp, 4);
  assert.equal(reading?.byFeature.reading, 3);
  assert.equal(reading?.byFeature.bookExercises, 1);
  const writing = summary.areas.find(a => a.area === "Writing");
  assert.equal(writing?.xp, 0);
  // Only the recent grant lands in the window, and empty areas are omitted there.
  assert.equal(summary.recent.totalXp, 3);
  assert.deepEqual(summary.recent.areas, [
    {
      area: "Reading",
      xp: 3,
    },
  ]);
});

test("grant functions honor overridden rates", () => {
  const rates = {
    ...DEFAULT_XP_RATES,
    shadowingLoop: 1,
    readingWordNote: 3,
  };
  const shadowing = shadowingXp(
    [
      {
        id: "sh1",
        title: "Shadowing 1",
        date: "2026-07-19",
        completedLoops: 4,
        createdAt: RECENT,
      },
    ],
    rates,
  );
  assert.equal(shadowing[0].xp, 4);
  const reading = readingXp(
    [
      {
        id: "r1",
        title: "Reading 1",
        mode: "line-by-line",
        difficulty: null,
        passive: false,
        timeSpentMinutes: 0,
        freeformTranslation: null,
        freeformCorrection: null,
        freeformNote: null,
        freeformVerdict: null,
        date: "2026-07-19",
        lines: null,
        wordNotes: [
          {
            id: "w1",
            word: "暑い",
            reading: "あつい",
            meaning: "hot",
            status: "shaky",
            flashcard: false,
            flashcardMadeAt: null,
            mySentenceId: "ms1",
          },
        ],
        createdAt: RECENT,
      },
    ],
    rates,
  );
  assert.equal(reading[0].xp, 3);
});

test("ceilToQuarter rounds up to the nearest 0.25", () => {
  assert.equal(ceilToQuarter(0), 0);
  assert.equal(ceilToQuarter(1), 1);
  assert.equal(ceilToQuarter(794 / 250), 3.25);
  assert.equal(ceilToQuarter(251 / 250), 1.25);
  assert.equal(ceilToQuarter(3.0001), 3.25);
});

test("theoryStudyXp scores pages by density → the chosen area, defaulting to Grammar", () => {
  const row = {
    id: "t1",
    title: "Theory 1",
    date: "2026-07-19",
    entryMode: "pages" as const,
    wordCount: null,
    notesCount: 0,
    learningArea: null,
  };
  const dense = theoryStudyXp([
    {
      ...row,
      pages: 3,
      density: "dense",
    },
  ]);
  assert.equal(dense[0].xp, 6);
  // No area chosen falls back to Grammar.
  assert.equal(dense[0].area, "Grammar");
  assert.equal(dense[0].feature, "theoryStudy");
  assert.equal(dense[0].dateOnly, "2026-07-19");
  assert.equal(
    theoryStudyXp([
      {
        ...row,
        pages: 3,
        density: "medium",
      },
    ])[0].xp,
    3,
  );
  assert.equal(
    theoryStudyXp([
      {
        ...row,
        pages: 3,
        density: "light",
      },
    ])[0].xp,
    1.5,
  );
  // Null density defaults to medium.
  assert.equal(
    theoryStudyXp([
      {
        ...row,
        pages: 2,
        density: null,
      },
    ])[0].xp,
    2,
  );
  // A chosen learning area is honored.
  assert.equal(
    theoryStudyXp([
      {
        ...row,
        pages: 3,
        density: "dense",
        learningArea: "Reading",
      },
    ])[0].area,
    "Reading",
  );
});

test("theoryStudyXp scores words at ⌈words/250⌉ rounded up to 0.25, plus notes", () => {
  const base = {
    id: "t1",
    title: null,
    date: "2026-07-19",
    entryMode: "words" as const,
    pages: null,
    density: null,
    notesCount: 0,
    learningArea: null,
  };
  assert.equal(
    theoryStudyXp([
      {
        ...base,
        wordCount: 794,
      },
    ])[0].xp,
    3.25,
  );
  assert.equal(
    theoryStudyXp([
      {
        ...base,
        wordCount: 250,
      },
    ])[0].xp,
    1,
  );
  assert.equal(
    theoryStudyXp([
      {
        ...base,
        wordCount: 251,
      },
    ])[0].xp,
    1.25,
  );
  // Zero words and zero notes earns nothing at all.
  assert.deepEqual(
    theoryStudyXp([
      {
        ...base,
        wordCount: 0,
      },
    ]),
    [],
  );
  // Notes add 0.25 each, on top of the word sub-total.
  assert.equal(
    theoryStudyXp([
      {
        ...base,
        wordCount: 250,
        notesCount: 2,
      },
    ])[0].xp,
    1.5,
  );
  // A words entry with only notes still earns from the notes.
  assert.equal(
    theoryStudyXp([
      {
        ...base,
        wordCount: 0,
        notesCount: 3,
      },
    ])[0].xp,
    0.75,
  );
});

test("the four dated sessions stamp dateOnly for local-day bucketing", () => {
  const reading = readingXp([
    {
      id: "r1",
      title: "R",
      mode: "freeform",
      difficulty: null,
      passive: false,
      timeSpentMinutes: 0,
      freeformTranslation: "One.",
      freeformCorrection: "One reference.",
      freeformNote: null,
      freeformVerdict: null,
      date: "2026-07-20",
      lines: null,
      wordNotes: null,
      createdAt: OLD,
    },
  ]);
  const writing = writingXp(
    [
      {
        id: "w1",
        text: "文。",
        date: "2026-07-20",
        corrections: null,
        createdAt: OLD,
      },
    ],
    [],
  );
  const listening = listeningXp([
    {
      id: "l1",
      title: "L",
      date: "2026-07-20",
      entries: null,
      passive: true,
      durationMinutes: 10,
      createdAt: OLD,
    },
  ]);
  const shadowing = shadowingXp([
    {
      id: "s1",
      title: "S",
      date: "2026-07-20",
      completedLoops: 4,
      createdAt: OLD,
    },
  ]);
  for (const grants of [reading, writing, listening, shadowing]) {
    assert.equal(grants[0].dateOnly, "2026-07-20");
  }
  // All four land in "today" via their learner date even though createdAt is old.
  const summary = summarizeGrants(
    [...reading, ...writing, ...listening, ...shadowing],
    7,
    new Date("2026-07-20T12:00:00Z"),
  );
  assert.ok(summary.today.totalXp > 0);
  assert.equal(summary.today.totalXp, summary.totalXp);
});

test("parseXpRateOverrides keeps only known keys with valid values", () => {
  const parsed = parseXpRateOverrides(
    JSON.stringify({
      shadowingLoop: 0.5,
      drillQuestion: -1,
      lessonLine: "2",
      nonsense: 9,
    }),
  );
  assert.deepEqual(parsed, {
    shadowingLoop: 0.5,
  });
  assert.deepEqual(parseXpRateOverrides("not json"), {});
  assert.deepEqual(parseXpRateOverrides(null), {});
});

test("summarizeGrants counts today against the caller's local calendar day", () => {
  // Caller is UTC+2 (tzOffsetMinutes = −120), so their July 20 runs 22:00 Jul 19 → 22:00 Jul 20 UTC.
  const now = new Date("2026-07-20T12:00:00Z");
  const summary = summarizeGrants(
    [
      // 23:30 July 19 local (21:30 Jul 19 UTC) → yesterday for this caller.
      {
        area: "Reading",
        feature: "reading",
        xp: 2,
        at: new Date("2026-07-19T21:30:00Z"),
      },
      // 01:00 July 20 local (23:00 Jul 19 UTC) → today, even though it's UTC-yesterday.
      {
        area: "Reading",
        feature: "reading",
        xp: 4,
        at: new Date("2026-07-19T23:00:00Z"),
      },
      // A date-only drill grant dated today counts regardless of the UTC-midnight `at`.
      {
        area: "Grammar",
        feature: "drills",
        xp: 0.25,
        at: new Date("2026-07-20"),
        dateOnly: "2026-07-20",
      },
      // …and one dated yesterday doesn't.
      {
        area: "Grammar",
        feature: "drills",
        xp: 0.5,
        at: new Date("2026-07-19"),
        dateOnly: "2026-07-19",
      },
    ],
    7,
    now,
    -120,
  );
  assert.equal(summary.today.totalXp, 4.25);
  // Today is also broken out per area with a per-feature makeup (only areas with XP today appear).
  assert.deepEqual(summary.today.areas, [
    {
      area: "Reading",
      xp: 4,
      byFeature: {
        reading: 4,
      },
    },
    {
      area: "Grammar",
      xp: 0.25,
      byFeature: {
        drills: 0.25,
      },
    },
  ]);
  // The two yesterday-dated grants land in the `yesterday` bucket, same per-area shape as today.
  assert.equal(summary.yesterday.totalXp, 2.5);
  assert.deepEqual(summary.yesterday.areas, [
    {
      area: "Reading",
      xp: 2,
      byFeature: {
        reading: 2,
      },
    },
    {
      area: "Grammar",
      xp: 0.5,
      byFeature: {
        drills: 0.5,
      },
    },
  ]);
  // dailyAreas mirrors the same day-bucketing over a 14-day window, newest first, area+xp only.
  assert.equal(summary.dailyAreas.length, 14);
  assert.equal(summary.dailyAreas[0].date, "2026-07-20");
  assert.deepEqual(summary.dailyAreas[0].areas, [
    {
      area: "Reading",
      xp: 4,
    },
    {
      area: "Grammar",
      xp: 0.25,
    },
  ]);
  assert.equal(summary.dailyAreas[1].date, "2026-07-19");
  assert.deepEqual(summary.dailyAreas[1].areas, [
    {
      area: "Reading",
      xp: 2,
    },
    {
      area: "Grammar",
      xp: 0.5,
    },
  ]);
  // Days with no logged XP are still present, just empty.
  assert.deepEqual(summary.dailyAreas[2].areas, []);
});

test("summarizeGrants treats today as the UTC day when no offset is given", () => {
  const now = new Date("2026-07-20T12:00:00Z");
  const summary = summarizeGrants(
    [
      {
        area: "Reading",
        feature: "reading",
        xp: 2,
        at: new Date("2026-07-20T01:30:00Z"),
      },
    ],
    7,
    now,
  );
  assert.equal(summary.today.totalXp, 2);
});

test("summarizeGrants counts pre-dayStartHour work toward the previous day", () => {
  // UTC caller, day starts at 3am. A grant at 01:30 UTC July 20 is before the 3am cutoff, so it
  // belongs to July 19; the same 01:30 grant would land on July 20 with the default midnight start.
  const now = new Date("2026-07-20T12:00:00Z");
  const grant = {
    area: "Reading" as const,
    feature: "reading" as const,
    xp: 2,
    at: new Date("2026-07-20T01:30:00Z"),
  };
  const withCutoff = summarizeGrants([grant], 7, now, 0, 3);
  assert.equal(withCutoff.today.totalXp, 0);
  assert.equal(withCutoff.yesterday.totalXp, 2);

  // A grant at 04:00 (after the 3am start) counts as today.
  const later = summarizeGrants(
    [
      {
        ...grant,
        at: new Date("2026-07-20T04:00:00Z"),
      },
    ],
    7,
    now,
    0,
    3,
  );
  assert.equal(later.today.totalXp, 2);
});

test("GET /api/xp/summary rejects an out-of-range days value", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: "/api/xp/summary?days=0",
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("GET /api/xp/summary rejects a non-integer days value", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: "/api/xp/summary?days=abc",
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("GET /api/xp/summary rejects an out-of-range timezone offset", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "GET",
    url: "/api/xp/summary?tzOffsetMinutes=900",
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("applyGoalBonus scales grants whose area a goal targets and records the bonus", () => {
  const grants: XpGrant[] = [
    {
      area: "Reading",
      feature: "reading",
      xp: 4,
      at: new Date("2026-07-19"),
    },
    {
      area: "Writing",
      feature: "writing",
      xp: 2,
      at: new Date("2026-07-19"),
    },
  ];
  const goals = [
    {
      id: "g1",
      title: "Read more",
      notes: null,
      learningAreas: ["Reading" as const],
      grammarPointIds: [],
      resources: [],
    },
  ];
  const [reading, writing] = applyGoalBonus(grants, goals);
  // Reading is targeted → ×1.25, with the 0.25× portion recorded.
  assert.equal(reading.xp, 5);
  assert.equal(reading.goalBonusXp, 1);
  // Writing isn't targeted → unchanged, no bonus.
  assert.equal(writing.xp, 2);
  assert.equal(writing.goalBonusXp, undefined);
});

test("applyGoalBonus returns the list untouched when there are no goals", () => {
  const grants: XpGrant[] = [
    {
      area: "Reading",
      feature: "reading",
      xp: 4,
      at: new Date("2026-07-19"),
    },
  ];
  assert.equal(applyGoalBonus(grants, []), grants);
});

test("summarizeGrants surfaces the goal-alignment bonus per area and overall", () => {
  const now = new Date("2026-07-20T12:00:00Z");
  const summary = summarizeGrants(
    [
      {
        area: "Reading",
        feature: "reading",
        xp: 5,
        goalBonusXp: 1,
        at: new Date("2026-07-20"),
        dateOnly: "2026-07-20",
      },
    ],
    7,
    now,
    0,
  );
  assert.equal(summary.areas.find(a => a.area === "Reading")?.goalBonusXp, 1);
  assert.equal(summary.goalBonusXp, 1);
  assert.equal(summary.today.areas.find(a => a.area === "Reading")?.goalBonusXp, 1);
  // Areas with no bonus omit the field entirely.
  assert.equal(summary.areas.find(a => a.area === "Writing")?.goalBonusXp, undefined);
});

/** Three dialogue lines, enough to check the per-line rate. */
function dialogueLines(count: number): DialogueLine[] {
  return Array.from(
    {
      length: count,
    },
    (_, i) => ({
      id: `l${i}`,
      speaker: i % 2 === 0 ? "田中さん" : "私",
      text: "こんにちは",
      reading: null,
      readingError: null,
      translation: null,
      hint: null,
    }),
  );
}

test("dialoguesXp earns nothing for a dialogue the learner only sourced", () => {
  const grants = dialoguesXp([
    {
      id: "dl1",
      title: "Genki L3",
      date: "2026-07-19",
      lines: dialogueLines(4),
      countsTowardXp: false,
      learningArea: "Speaking",
    },
  ]);
  assert.deepEqual(grants, []);
});

test("dialoguesXp grants 1xp per line for a self-written dialogue", () => {
  const [grant] = dialoguesXp([
    {
      id: "dl1",
      title: "My own conversation",
      date: "2026-07-19",
      lines: dialogueLines(4),
      countsTowardXp: true,
      learningArea: "Speaking",
    },
  ]);
  assert.equal(grant.xp, 4 * DEFAULT_XP_RATES.dialogueLine);
  assert.equal(grant.area, "Speaking");
  assert.equal(grant.feature, "dialogues");
  assert.equal(grant.dateOnly, "2026-07-19");
  assert.equal(grant.to, "/dialogues/$id");
  assert.deepEqual(grant.params, {
    id: "dl1",
  });
});

test("dialoguesXp honours the dialogue's own learning area, defaulting to Speaking", () => {
  const [writing] = dialoguesXp([
    {
      id: "dl1",
      title: "Written scene",
      date: "2026-07-19",
      lines: dialogueLines(2),
      countsTowardXp: true,
      learningArea: "Writing",
    },
  ]);
  assert.equal(writing.area, "Writing");

  const [fallback] = dialoguesXp([
    {
      id: "dl2",
      title: "Unlabelled",
      date: "2026-07-19",
      lines: dialogueLines(2),
      countsTowardXp: true,
      learningArea: null,
    },
  ]);
  assert.equal(fallback.area, "Speaking");
});

test("dialoguesXp ignores a counted dialogue with no lines", () => {
  assert.deepEqual(
    dialoguesXp([
      {
        id: "dl1",
        title: "Empty",
        date: "2026-07-19",
        lines: null,
        countsTowardXp: true,
        learningArea: "Speaking",
      },
    ]),
    [],
  );
});

/* ── Learner-chosen area and XP opt-out (shared session fields) ─────────────────────────────────── */

test("a session's XP credits the learner's chosen area instead of the feature default", () => {
  const [listening] = listeningXp([
    {
      id: "l1",
      title: "Grammar drills on video",
      date: "2026-07-20",
      entries: null,
      passive: true,
      durationMinutes: 10,
      createdAt: new Date("2026-07-20T00:00:00Z"),
      learningArea: "Grammar",
    },
  ]);
  assert.equal(listening.area, "Grammar");

  const [shadowing] = shadowingXp([
    {
      id: "s1",
      title: "S",
      date: "2026-07-20",
      completedLoops: 4,
      createdAt: new Date("2026-07-20T00:00:00Z"),
      learningArea: "Listening",
    },
  ]);
  assert.equal(shadowing.area, "Listening");

  const [reading] = readingXp([
    {
      id: "r1",
      title: "R",
      mode: "freeform",
      difficulty: null,
      passive: true,
      timeSpentMinutes: 20,
      freeformTranslation: null,
      freeformCorrection: null,
      freeformNote: null,
      freeformVerdict: null,
      lines: null,
      wordNotes: null,
      date: "2026-07-20",
      createdAt: new Date("2026-07-20T00:00:00Z"),
      learningArea: "Vocabulary",
    },
  ]);
  assert.equal(reading.area, "Vocabulary");
});

test("a session with no chosen area still credits the feature default", () => {
  const [listening] = listeningXp([
    {
      id: "l1",
      title: "L",
      date: "2026-07-20",
      entries: null,
      passive: true,
      durationMinutes: 10,
      createdAt: new Date("2026-07-20T00:00:00Z"),
    },
  ]);
  assert.equal(listening.area, "Listening");
});

test("a session marked as not counting toward XP earns nothing", () => {
  assert.deepEqual(
    listeningXp([
      {
        id: "l1",
        title: "L",
        date: "2026-07-20",
        entries: null,
        passive: true,
        durationMinutes: 10,
        createdAt: new Date("2026-07-20T00:00:00Z"),
        countsTowardXp: false,
      },
    ]),
    [],
  );
  assert.deepEqual(
    shadowingXp([
      {
        id: "s1",
        title: "S",
        date: "2026-07-20",
        completedLoops: 4,
        createdAt: new Date("2026-07-20T00:00:00Z"),
        countsTowardXp: false,
      },
    ]),
    [],
  );
});

test("a lesson's minutes credit only the chosen area instead of splitting three ways", () => {
  const split = lessonXp([
    {
      id: "x1",
      title: "L",
      date: "2026-07-20",
      listeningNotes: null,
      wordNotes: null,
      durationMinutes: 60,
    },
  ]);
  assert.deepEqual(split.map(g => g.area).sort(), ["Grammar", "Listening", "Speaking"]);

  const focused = lessonXp([
    {
      id: "x2",
      title: "L",
      date: "2026-07-20",
      listeningNotes: null,
      wordNotes: null,
      durationMinutes: 60,
      learningArea: "Grammar",
    },
  ]);
  assert.deepEqual(
    focused.map(g => g.area),
    ["Grammar"],
  );
  // The hour is credited once, not three times over.
  assert.equal(focused.length, 1);
});

test("practicePassXp grants per completed pass, dated by the pass timestamp", () => {
  const grants = practicePassXp([
    {
      id: "ps-1",
      text: "猫が寝ている。",
      passes: {
        read: "2026-07-19T09:00:00.000Z",
        guess: "2026-07-20T09:00:00.000Z",
      },
      createdAt: OLD,
    },
  ]);
  assert.equal(grants.length, 2);
  assert.deepEqual(
    grants.map(g => g.area),
    ["Vocabulary", "Vocabulary"],
  );
  assert.deepEqual(
    grants.map(g => g.feature),
    ["practice", "practice"],
  );
  assert.deepEqual(
    grants.map(g => g.xp),
    [DEFAULT_XP_RATES.practicePass, DEFAULT_XP_RATES.practicePass],
  );
  assert.deepEqual(
    grants.map(g => g.at.toISOString()),
    ["2026-07-19T09:00:00.000Z", "2026-07-20T09:00:00.000Z"],
  );
  // Both grants share the sentence's sourceId so the activity feed merges them into one item.
  assert.deepEqual(
    grants.map(g => g.sourceId),
    ["ps-1", "ps-1"],
  );
});

test("practicePassXp dates legacy boolean and unparsable passes by createdAt", () => {
  const grants = practicePassXp([
    {
      id: "ps-2",
      text: "犬が走る。",
      passes: {
        read: true,
        lookup: "not-a-date",
        produce: false,
      },
      createdAt: RECENT,
    },
  ]);
  // `false` earns nothing; `true` and the bad timestamp both fall back to createdAt.
  assert.equal(grants.length, 2);
  assert.deepEqual(
    grants.map(g => g.at),
    [RECENT, RECENT],
  );
});

test("practicePassXp ignores sentences with no passes", () => {
  assert.deepEqual(
    practicePassXp([
      {
        id: "ps-3",
        text: "空",
        passes: null,
        createdAt: NOW,
      },
      {
        id: "ps-4",
        text: "空",
        passes: {},
        createdAt: NOW,
      },
    ]),
    [],
  );
});

test("practicePassXp honours a rate override", () => {
  const rates = {
    ...DEFAULT_XP_RATES,
    practicePass: 2,
  };
  const grants = practicePassXp(
    [
      {
        id: "ps-5",
        text: "雨が降る。",
        passes: {
          card: true,
        },
        createdAt: NOW,
      },
    ],
    rates,
  );
  assert.deepEqual(
    grants.map(g => g.xp),
    [2],
  );
});

test("correctionTriageXp grants Writing XP per triaged correction, dated by triagedAt", () => {
  const grants = correctionTriageXp([
    {
      id: "c-1",
      original: "学校を行きます",
      triage: {
        bucket: "rule_gap",
        path: [],
        ruleTagKey: "particle-を-に",
        triagedAt: "2026-07-20T10:30:00.000Z",
        producedCardIds: [],
      },
    },
    {
      // Still in the Inbox: no XP until the learner works through it.
      id: "c-2",
      original: "未処理",
      triage: null,
    },
  ]);
  assert.equal(grants.length, 1);
  assert.equal(grants[0]?.area, "Writing");
  assert.equal(grants[0]?.feature, "corrections");
  assert.equal(grants[0]?.xp, DEFAULT_XP_RATES.correctionTriaged);
  assert.equal(grants[0]?.at.toISOString(), "2026-07-20T10:30:00.000Z");
  assert.equal(grants[0]?.to, "/mistake-review/log");
});

test("correctionTriageXp skips a triage record with an unparsable timestamp", () => {
  assert.deepEqual(
    correctionTriageXp([
      {
        id: "c-3",
        original: "壊れた日付",
        triage: {
          bucket: "register",
          path: [],
          scene: "formal-email",
          triagedAt: "not-a-date",
          producedCardIds: [],
        },
      },
    ]),
    [],
  );
});

test("correctionTriageXp honours a rate override", () => {
  const rates = {
    ...DEFAULT_XP_RATES,
    correctionTriaged: 1.5,
  };
  const grants = correctionTriageXp(
    [
      {
        id: "c-4",
        original: "行くだ",
        triage: {
          bucket: "collocation",
          path: [],
          triagedAt: "2026-07-20T11:00:00.000Z",
          producedCardIds: [],
        },
      },
    ],
    rates,
  );
  assert.deepEqual(
    grants.map(g => g.xp),
    [1.5],
  );
});
