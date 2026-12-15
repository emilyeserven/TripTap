import type { Lesson } from "@sentence-bank/types";

import { planLessonImport } from "@sentence-bank/types";
import { describe, expect, it } from "vitest";

import {
  buildLessonImportPrompt,
  initialSelection,
  lessonHasNotes,
  selectionCount,
  selectionToInput,
} from "./lesson-import";

const lesson: Lesson = {
  id: "l1",
  title: null,
  date: "2026-12-08",
  language: "Japanese",
  tutorId: null,
  notes: "予約 vs 予定\n明日のレストランを予定しました → 予約",
  listeningNotes: [
    {
      id: "n1",
      text: "しておく",
      context: "prep for later",
    },
    {
      id: "n2",
      text: "  ",
    },
  ],
  wordNotes: [
    {
      id: "w1",
      word: "席",
      reading: "せき",
      meaning: "seat",
      notes: null,
      status: "unknown",
      flashcard: false,
      flashcardMadeAt: null,
    },
  ],
  answerSheetIds: null,
  homework: [
    {
      id: "h1",
      title: "Read chapter 2",
      notes: null,
      resources: [],
      done: false,
    },
  ],
  durationMinutes: 0,
  learningArea: null,
  countsTowardXp: true,
  createdAt: "2026-12-08T00:00:00Z",
  updatedAt: "2026-12-08T00:00:00Z",
};

describe("buildLessonImportPrompt", () => {
  it("drops the file header and appends the lesson as JSON", () => {
    const prompt = buildLessonImportPrompt(lesson, "Yuki");
    expect(prompt).not.toContain("# Tutor-lesson import prompt");
    expect(prompt).toContain("Return the JSON object only.");
    const json = JSON.parse(prompt.slice(prompt.lastIndexOf("\n{\n")));
    expect(json.tutor).toBe("Yuki");
    expect(json.listeningNotes).toEqual([
      {
        text: "しておく",
        context: "prep for later",
      },
    ]);
    expect(json.alreadyFlagged).toEqual(["席"]);
    expect(json.existingHomework).toEqual(["Read chapter 2"]);
  });
});

describe("lessonHasNotes", () => {
  it("is false when the notes and listening notes are blank", () => {
    expect(lessonHasNotes(lesson)).toBe(true);
    expect(
      lessonHasNotes({
        notes: " ",
        listeningNotes: [
          {
            id: "x",
            text: "",
          },
        ],
      }),
    ).toBe(false);
  });
});

describe("selection", () => {
  const plan = planLessonImport(
    {
      title: "Booking a restaurant",
      words: [
        {
          word: "席",
        },
        {
          word: "予約",
          reading: "よやく",
          queue: true,
        },
      ],
      homework: [
        { title: "Read chapter 2" },
        { title: "Exercises 3-5 on p. 42", notes: "Due Friday" },
      ],
      sentences: [
        {
          text: "明日のレストランを予定しました。",
          correction: "明日のレストランを予約しました。",
        },
      ],
    },
    {
      title: null,
      wordNotes: lesson.wordNotes ?? [],
      homeworkTitles: (lesson.homework ?? []).map(h => h.title),
      sentenceTexts: [],
      grammarPoints: [],
    },
  );

  it("starts with everything but duplicates, queueing what the LLM suggested", () => {
    const selection = initialSelection(plan);
    expect([...selection.words]).toEqual([1]);
    expect([...selection.queue]).toEqual([1]);
    expect([...selection.homework]).toEqual([1]);
    expect(selectionCount(selection)).toBe(4);
  });

  it("sends only kept items, with queue set from the toggle", () => {
    const selection = initialSelection(plan);
    selection.queue.delete(1);
    selection.title = false;
    const input = selectionToInput(plan, selection);
    expect(input.title).toBeUndefined();
    expect(input.words).toEqual([
      {
        word: "予約",
        reading: "よやく",
        queue: false,
      },
    ]);
    expect(input.homework).toEqual([{ title: "Exercises 3-5 on p. 42", notes: "Due Friday" }]);
    expect(input.sentences).toHaveLength(1);
    expect(input.grammar).toEqual([]);
  });
});
