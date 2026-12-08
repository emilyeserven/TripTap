import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ThemeBadges } from "./ThemeBadges";

const useThemes = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useThemes", () => ({
  useThemes,
}));

const themes = [
  {
    id: "t1",
    name: "Travel",
    createdAt: "",
    updatedAt: "",
  },
];

describe("ThemeBadges", () => {
  beforeEach(() => {
    useThemes.mockReset();
    useThemes.mockReturnValue({
      data: themes,
    });
  });

  it("shows the themes an item is tagged with, skipping deleted ones", () => {
    render(<ThemeBadges ids={["gone", "t1"]} />);
    expect(screen.getByText("Travel")).toBeTruthy();
    expect(screen.queryByText("gone")).toBeNull();
  });

  it("renders and fetches nothing for an untagged item", () => {
    const { container } = render(<ThemeBadges ids={null} />);
    expect(container.innerHTML).toBe("");
    expect(useThemes).not.toHaveBeenCalled();
  });
});
