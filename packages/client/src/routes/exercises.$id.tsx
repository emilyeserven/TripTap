import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * Layout for a single question sheet. It only renders its child route — the read-only view
 * (`/exercises/$id/`) or the edit form (`/exercises/$id/edit`).
 */
export const Route = createFileRoute("/exercises/$id")({
  component: Outlet,
});
