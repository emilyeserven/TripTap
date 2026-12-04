import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * Layout for a single shadowing session. It only renders its child route — the interactive view
 * (`/shadowing-sessions/$id/`) or the edit form (`/shadowing-sessions/$id/edit`).
 */
export const Route = createFileRoute("/shadowing-sessions/$id")({
  component: Outlet,
});
