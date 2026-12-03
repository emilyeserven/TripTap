import { createFileRoute, redirect } from "@tanstack/react-router";

/** Legacy route — Today is now the home page. */
export const Route = createFileRoute("/start")({
  beforeLoad: () => {
    throw redirect({
      to: "/",
    });
  },
});
