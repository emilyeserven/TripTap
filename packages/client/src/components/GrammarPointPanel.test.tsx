import type { GrammarPoint } from "@sentence-bank/types";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GrammarPointPanel } from "./GrammarPointPanel";

const {
  mutateAsync,
} = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
}));

vi.mock("@/hooks/useGrammarPoints", () => ({
  useUpdateGrammarPoint: () => ({
    mutateAsync,
    isPending: false,
  }),
}));

const point: GrammarPoint = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "〜たい",
  nuance: null,
  summary: null,
  constructions: [],
  relations: [],
  resources: [],
  examples: [],
  easyExamples: [],
  starred: false,
  tagId: null,
  tagName: null,
  renshuuGrammarId: null,
  ruleSlug: null,
  origin: "note",
  status: "settled",
  mergedIntoId: null,
  aiLessonId: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

describe("GrammarPointPanel", () => {
  beforeEach(() => {
    mutateAsync.mockReset();
    mutateAsync.mockResolvedValue(point);
  });

  it("keeps Save disabled until the id changes, then saves the trimmed value", async () => {
    render(<GrammarPointPanel point={point} />);
    const save = screen.getByRole("button", {
      name: "Save",
    });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Renshuu grammar id (optional)"), {
      target: {
        value: " 4821 ",
      },
    });
    fireEvent.click(save);
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({
      id: point.id,
      input: {
        renshuuGrammarId: "4821",
      },
    }));
  });

  it("clears the id by saving null when the field is emptied", async () => {
    render(
      <GrammarPointPanel
        point={{
          ...point,
          renshuuGrammarId: "4821",
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText("Renshuu grammar id (optional)"), {
      target: {
        value: "",
      },
    });
    fireEvent.click(screen.getByRole("button", {
      name: "Save",
    }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({
      id: point.id,
      input: {
        renshuuGrammarId: null,
      },
    }));
  });
});
