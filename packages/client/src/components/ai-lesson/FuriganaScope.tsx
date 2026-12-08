import type { ReactNode } from "react";

import { useUiStore } from "@/stores/uiStore";

import { FuriganaContext } from "./furigana-context";

/** Provides the app-wide furigana setting to AI Lesson content rendered inside it. */
export function FuriganaScope({ children }: { children: ReactNode }) {
  const furigana = useUiStore(s => s.furigana);
  return <FuriganaContext.Provider value={furigana}>{children}</FuriganaContext.Provider>;
}
