import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * Layout for a single drill session. It only renders its child route — the read-only view
 * (`/drill-log/$id/`) or the edit form (`/drill-log/$id/edit`).
 */
export const Route = createFileRoute("/drill-log/$id")({
  component: Outlet,
});
