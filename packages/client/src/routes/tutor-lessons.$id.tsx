import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * Layout for a single lesson. It only renders its child route — the read-only view
 * (`/tutor-lessons/$id/`) or the edit form (`/tutor-lessons/$id/edit`).
 */
export const Route = createFileRoute("/tutor-lessons/$id")({
  component: Outlet,
});
