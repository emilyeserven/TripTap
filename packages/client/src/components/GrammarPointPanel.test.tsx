import type { GrammarPoint } from "@sentence-bank/types";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GrammarPointPanel } from "./GrammarPointPanel";

const {
  mutateAsync, searchState,
} = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  searchState: {
    mutate: vi.fn(),
    isPending: false,
    data: undefined as unknown,
  },
}));

vi.mock("@/hooks/useRenshuu", () => ({
  useRenshuuGrammarSearch: () => searchState,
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
  renshuuGrammarUrl: null,
  jlpt: null,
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
    searchState.mutate.mockReset();
    searchState.data = undefined;
  });

  it("shows the stored JLPT level only when there is one", () => {
    const {
      rerender,
    } = render(<GrammarPointPanel point={point} />);
    expect(screen.queryByText(/^JLPT /)).toBeNull();
    rerender(
      <GrammarPointPanel
        point={{
          ...point,
          renshuuGrammarId: "184",
          renshuuGrammarUrl: "https://www.renshuu.org/grammar/184/",
          jlpt: "N4",
        }}
      />,
    );
    expect(screen.getByText("JLPT N4")).toBeInTheDocument();
  });

  it("keeps Save disabled until the id changes, then saves the trimmed value", async () => {
    render(<GrammarPointPanel point={point} />);
    const save = screen.getByRole("button", {
      name: "Save",
    });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Renshuu grammar (id or link, optional)"), {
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
    fireEvent.change(screen.getByLabelText("Renshuu grammar (id or link, optional)"), {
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

  it("stores only the id when a Renshuu page link is pasted", async () => {
    render(<GrammarPointPanel point={point} />);
    fireEvent.change(screen.getByLabelText("Renshuu grammar (id or link, optional)"), {
      target: {
        value: "https://www.renshuu.org/grammar/184/%E3%81%95%E3%81%88",
      },
    });
    fireEvent.click(screen.getByRole("button", {
      name: "Save",
    }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({
      id: point.id,
      input: {
        renshuuGrammarId: "184",
      },
    }));
  });

  it("flags text that is neither an id nor a Renshuu link and won't save it", () => {
    render(<GrammarPointPanel point={point} />);
    fireEvent.change(screen.getByLabelText("Renshuu grammar (id or link, optional)"), {
      target: {
        value: "https://example.com/grammar/184",
      },
    });
    expect(screen.getByText(/Paste a Renshuu grammar id/)).toBeInTheDocument();
    expect(screen.getByRole("button", {
      name: "Save",
    })).toBeDisabled();
  });

  it("links to the Renshuu page when the point has an id", () => {
    render(
      <GrammarPointPanel
        point={{
          ...point,
          renshuuGrammarId: "184",
          renshuuGrammarUrl: "https://www.renshuu.org/grammar/184/",
        }}
      />,
    );
    expect(screen.getByRole("link", {
      name: /Open on Renshuu/,
    })).toHaveAttribute("href", "https://www.renshuu.org/grammar/184/");
  });

  it("searches Renshuu by the point's title and links a result in one click", async () => {
    searchState.data = [{
      id: "927",
      titleJapanese: "たい",
      titleEnglish: "want to",
      meaning: "want to do",
      url: "https://www.renshuu.org/grammar/927/",
    }];
    render(<GrammarPointPanel point={point} />);
    fireEvent.click(screen.getByRole("button", {
      name: /Find on Renshuu/,
    }));
    expect(searchState.mutate).toHaveBeenCalledWith("〜たい");
    fireEvent.click(screen.getByRole("button", {
      name: "Link",
    }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({
      id: point.id,
      input: {
        renshuuGrammarId: "927",
      },
    }));
  });
});
