import type { GrammarCondenseExport } from "@sentence-bank/types";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GrammarCondenseReview } from "./GrammarCondenseReview";

const { mutateAsync } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
}));

vi.mock("@/hooks/useGrammarPoints", () => ({
  useApplyCondense: () => ({
    mutateAsync,
    isPending: false,
  }),
}));

const SETTLED = "11111111-1111-4111-8111-111111111111";
const NEW_A = "22222222-2222-4222-8222-222222222222";

const data: GrammarCondenseExport = {
  settled: [
    {
      id: SETTLED,
      title: "〜たい",
      nuance: "wanting to do",
      summary: null,
      tagName: null,
    },
  ],
  new: [
    {
      id: NEW_A,
      title: "たい form",
      nuance: "I want to…",
      summary: null,
      tagName: null,
      examples: [
        {
          jp: "食べたい。",
          en: "I want to eat.",
        },
      ],
      aiLessonTitle: "Café",
    },
  ],
};

function paste(value: string) {
  fireEvent.change(screen.getByLabelText("LLM answer"), {
    target: {
      value,
    },
  });
  fireEvent.click(
    screen.getByRole("button", {
      name: "Review decisions",
    }),
  );
}

describe("GrammarCondenseReview", () => {
  beforeEach(() => {
    mutateAsync.mockReset();
  });

  it("says so when there is nothing to condense", () => {
    render(
      <GrammarCondenseReview
        data={{
          settled: data.settled,
          new: [],
        }}
      />,
    );
    expect(screen.getByText(/Nothing to condense/)).toBeInTheDocument();
  });

  it("shows parse errors and applies nothing for a bad answer", () => {
    render(<GrammarCondenseReview data={data} />);
    paste("{ not json }");
    expect(screen.getByText(/Invalid JSON/)).toBeInTheDocument();
    expect(screen.queryByText("3. Review and apply")).not.toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("shows the proposal for review and writes nothing until Apply", async () => {
    mutateAsync.mockResolvedValue({
      merged: 1,
      kept: 0,
      dropped: 0,
      skipped: [],
    });
    render(<GrammarCondenseReview data={data} />);
    paste(
      JSON.stringify({
        decisions: [
          {
            id: NEW_A,
            action: "merge",
            intoId: SETTLED,
            reason: "Same usage as the settled point.",
          },
        ],
      }),
    );

    expect(screen.getByText("Merges into 〜たい")).toBeInTheDocument();
    expect(screen.getByText("Same usage as the settled point.")).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Apply 1 of 1",
      }),
    );
    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith([
        {
          id: NEW_A,
          action: "merge",
          intoId: SETTLED,
          reason: "Same usage as the settled point.",
        },
      ]),
    );
    expect(await screen.findByText("1 merged, 0 kept, 0 dropped.")).toBeInTheDocument();
  });

  it("flags a proposal the server would refuse and leaves it skipped", () => {
    render(<GrammarCondenseReview data={data} />);
    paste(
      JSON.stringify({
        decisions: [
          {
            id: NEW_A,
            action: "merge",
          },
        ],
      }),
    );
    expect(screen.getByText(/A merge needs an intoId/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Apply 0 of 1",
      }),
    ).toBeDisabled();
  });
});
