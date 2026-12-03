import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * Layout for a single sentence list. It only renders its child route — the view
 * (`/sentence-lists/$id/`) or the edit form (`/sentence-lists/$id/edit`).
 */
export const Route = createFileRoute("/sentence-lists/$id")({
  component: Outlet,
});
