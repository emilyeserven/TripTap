import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * Layout for a single grammar note. It only renders its child route — the read-only view
 * (`/grammar/$id/`) or the edit form (`/grammar/$id/edit`).
 */
export const Route = createFileRoute("/grammar/$id")({
  component: Outlet,
});
