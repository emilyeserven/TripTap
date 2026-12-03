import { createFileRoute } from "@tanstack/react-router";

import { ThemesManager } from "@/components/ThemesManager";
import { usePageTitle } from "@/hooks/usePageTitle";

export const Route = createFileRoute("/themes")({
  component: ThemesPage,
});

function ThemesPage() {
  usePageTitle("Themes");

  return (
    <section className="max-w-3xl space-y-6">
      <ThemesManager />
    </section>
  );
}
