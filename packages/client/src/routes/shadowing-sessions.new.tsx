import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { ShadowingSessionForm } from "@/components/ShadowingSessionForm";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/usePageTitle";

export const Route = createFileRoute("/shadowing-sessions/new")({
  component: NewShadowingSessionPage,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    bookmarkId?: string;
    bookmarkTitle?: string;
    bookmarkUrl?: string;
    listId?: string;
  } => ({
    bookmarkId: typeof search.bookmarkId === "string" ? search.bookmarkId : undefined,
    bookmarkTitle: typeof search.bookmarkTitle === "string" ? search.bookmarkTitle : undefined,
    bookmarkUrl: typeof search.bookmarkUrl === "string" ? search.bookmarkUrl : undefined,
    listId: typeof search.listId === "string" ? search.listId : undefined,
  }),
});

function NewShadowingSessionPage() {
  usePageTitle("New shadowing session");
  const navigate = useNavigate();
  const { bookmarkId, bookmarkTitle, bookmarkUrl, listId } = Route.useSearch();
  const initialBookmark = bookmarkId
    ? {
        id: bookmarkId,
        title: bookmarkTitle ?? "",
        url: bookmarkUrl ?? null,
      }
    : undefined;

  return (
    <section className="max-w-3xl space-y-6">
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
      <div>
        <p className="text-sm text-muted-foreground">
          Set a video and define segments to loop. You can import segments from a bookmark’s
          sections.
        </p>
      </div>
      <ShadowingSessionForm
        initialBookmark={initialBookmark}
        initialListId={listId}
        onSuccess={id =>
          navigate({
            to: "/shadowing-sessions/$id",
            params: {
              id,
            },
          })
        }
      />
    </section>
  );
}
