import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeVocab } from "@/test-utils/vocab";

import { VocabQueueView } from "./VocabQueueView";

const mocks = vi.hoisted(() => ({
  markAdded: vi.fn(),
  eject: vi.fn(),
  restore: vi.fn(),
  setStatus: vi.fn(),
  check: vi.fn(),
}));

vi.mock("@/hooks/useVocabQueue", () => {
  const mutation = (mutate: unknown) => () => ({
    mutate,
    isPending: false,
  });
  return {
    useMarkVocabAdded: mutation(mocks.markAdded),
    useEjectVocab: mutation(mocks.eject),
    useRestoreVocab: mutation(mocks.restore),
    useSetRenshuuStatus: mutation(mocks.setStatus),
    useCheckRenshuu: mutation(mocks.check),
  };
});

vi.mock("@/components/AddToBasketButton", () => ({
  AddToBasketButton: () => null,
}));
vi.mock("@/components/VocabBankCardMedia", () => ({
  VocabBankCardMedia: () => null,
}));

const words = [
  makeVocab({
    id: "a",
    term: "猫",
    reading: "ねこ",
  }),
  makeVocab({
    id: "b",
    term: "ござる",
    reading: null,
  }),
];

const view = (tab: "to-add" | "not-in-renshuu" | "added" | "ejected") =>
  render(
    <VocabQueueView
      tab={tab}
      words={words}
      sourceName={() => null}
      onDelete={vi.fn()}
    />,
  );

describe("VocabQueueView", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
  });

  it("shows the Renshuu paste list for the to-add tab", async () => {
    view("to-add");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Copy 2 for Renshuu",
      }),
    );
    const box = await screen.findByLabelText("Words to paste into Renshuu");
    expect((box as HTMLTextAreaElement).value).toBe("猫/ねこ\nござる");
  });

  it("flags a word as missing from Renshuu, and ejects one", () => {
    view("to-add");
    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Not in Renshuu",
      })[0],
    );
    expect(mocks.setStatus).toHaveBeenCalledWith({
      id: "a",
      status: "not_found",
    });
    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Eject",
      })[1],
    );
    expect(mocks.eject).toHaveBeenCalledWith("b");
  });

  it("offers hand-adding on the not-in-Renshuu tab and no bulk copy", () => {
    view("not-in-renshuu");
    expect(
      screen.queryByRole("button", {
        name: /Copy/,
      }),
    ).toBeNull();
    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Added by hand",
      })[0],
    );
    expect(mocks.markAdded).toHaveBeenCalledWith(["a"]);
  });

  it("only offers restoring on the ejected tab", () => {
    view("ejected");
    expect(
      screen.queryByRole("button", {
        name: "Eject",
      }),
    ).toBeNull();
    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Restore to queue",
      })[0],
    );
    expect(mocks.restore).toHaveBeenCalledWith("a");
  });
});
