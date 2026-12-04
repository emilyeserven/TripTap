import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Pencil } from "lucide-react";

import { ShadowingSessionView } from "@/components/ShadowingSessionView";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShadowingSession } from "@/hooks/useShadowingSessions";

export const Route = createFileRoute("/shadowing-sessions/$id/")({
  component: ViewShadowingSessionPage,
});

function ViewShadowingSessionPage() {
  const {
    id,
  } = Route.useParams();
  const {
    data, isLoading, error,
  } = useShadowingSession(id);

  usePageTitle(data?.title ?? "");

  if (isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (error) return <p className="text-destructive">{error.message}</p>;
  if (!data) return <p className="text-muted-foreground">Session not found.</p>;

  return (
    <section className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          asChild
          variant="ghost"
          size="sm"
        >
          <Link to="/shadowing-sessions">
            <ArrowLeft className="size-4" />
            All sessions
          </Link>
        </Button>
        <div className="flex items-center gap-2">
          <Button
            asChild
            variant="outline"
            size="sm"
          >
            <Link
              to="/shadowing-sessions/$id/edit"
              params={{
                id,
              }}
            >
              <Pencil className="size-4" />
              Edit
            </Link>
          </Button>
        </div>
      </div>

      <ShadowingSessionView session={data} />
    </section>
  );
}
