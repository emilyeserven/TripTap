import { createFileRoute, redirect } from "@tanstack/react-router";

/** Legacy route — Shadowing Lists were renamed Sentence Lists once they became general collections. */
export const Route = createFileRoute("/shadowing-lists/")({
  beforeLoad: () => {
    throw redirect({
      to: "/sentence-lists",
    });
  },
});
