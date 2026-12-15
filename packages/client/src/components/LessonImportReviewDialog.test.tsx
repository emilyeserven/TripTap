import { planLessonImport } from "@sentence-bank/types";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LessonImportReviewDialog } from "./LessonImportReviewDialog";

const plan = planLessonImport(
  {
    words: [
      {
        word: "席",
      },
      {
        word: "予約",
        reading: "よやく",
        meaning: "reservation",
        queue: true,
      },
    ],
    homework: [{ title: "Exercises 3-5 on p. 42", notes: "Use 〜ておく." }],
    sentences: [
      {
        text: "明日のレストランを予定しました。",
        correction: "明日のレストランを予約しました。",
      },
    ],
    grammar: [
      {
        title: "〜ておく",
        nuance: "preparation",
      },
    ],
  },
  {
    title: "Lesson 4",
    wordNotes: [
      {
        word: "席",
        reading: null,
      },
    ],
    homeworkTitles: [],
    sentenceTexts: [],
    grammarPoints: [],
  },
);

describe("LessonImportReviewDialog", () => {
  it("shows the corrected sentence only, unchecks duplicates, and applies the kept items", () => {
    const onApply = vi.fn(async () => undefined);
    render(
      <LessonImportReviewDialog
        plan={plan}
        open
        onOpenChange={vi.fn()}
        onApply={onApply}
        applying={false}
        error={null}
      />,
    );

    expect(screen.getByText("明日のレストランを予約しました。")).toBeTruthy();
    expect(screen.queryByText("明日のレストランを予定しました。")).toBeNull();
    expect(screen.getByText(/Already flagged on this lesson/)).toBeTruthy();
    expect(screen.getByText("Exercises 3-5 on p. 42")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Add 4 items",
      }),
    );
    expect(onApply).toHaveBeenCalledWith({
      words: [
        {
          word: "予約",
          reading: "よやく",
          meaning: "reservation",
          queue: true,
        },
      ],
      homework: [plan.homework[0]?.item],
      sentences: [plan.sentences[0]?.item],
      grammar: [plan.grammar[0]?.item],
    });
  });
});
