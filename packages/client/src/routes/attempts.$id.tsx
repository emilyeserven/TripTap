import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * Layout for a single answer sheet. It only renders its child route — the read-only view
 * (`/attempts/$id/`) or the edit form (`/attempts/$id/edit`).
 */
export const Route = createFileRoute("/attempts/$id")({
  component: Outlet,
});
