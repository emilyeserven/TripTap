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

    fireEvent.click(
      screen.getByRole("button", {
        name: "Add 3 items",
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
      sentences: [plan.sentences[0]?.item],
      grammar: [plan.grammar[0]?.item],
    });
  });
});
