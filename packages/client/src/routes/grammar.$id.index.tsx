import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Pencil } from "lucide-react";

import { GrammarNoteView } from "@/components/GrammarNoteView";
import { GrammarPointPanel } from "@/components/GrammarPointPanel";
import { GrammarPointView } from "@/components/GrammarPointView";
import { Button } from "@/components/ui/button";
import { useGrammarNote } from "@/hooks/useGrammarNotes";
import { useGrammarPoint } from "@/hooks/useGrammarPoints";
import { usePageTitle } from "@/hooks/usePageTitle";

export const Route = createFileRoute("/grammar/$id/")({
  component: ViewGrammarNotePage,
});

/**
 * A grammar point's page. Every point lives in the master grammar table under the id of the note
 * or AI-lesson pattern it came from, so one URL serves both: a note-backed point renders the full
 * note view, and a point with no note (kept from an AI lesson, or created through the API) renders
 * the plain point view.
 */
function ViewGrammarNotePage() {
  const {
    id,
  } = Route.useParams();
  const {
    data: point, isLoading, error,
  } = useGrammarPoint(id);
  usePageTitle(point ? point.title : "");

  if (isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (error) return <p className="text-destructive">{error.message}</p>;
  if (!point) return <p className="text-muted-foreground">Grammar point not found.</p>;

  return (
    <section className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          asChild
          variant="ghost"
          size="sm"
        >
          <Link to="/grammar">
            <ArrowLeft className="size-4" />
            All grammar
          </Link>
        </Button>
        {point.origin === "note"
          ? (
            <Button
              asChild
              variant="outline"
              size="sm"
            >
              <Link
                to="/grammar/$id/edit"
                params={{
                  id,
                }}
              >
                <Pencil className="size-4" />
                Edit
              </Link>
            </Button>
          )
          : null}
      </div>

      {point.origin === "note" ? <NoteBody id={id} /> : <GrammarPointView point={point} />}
      <GrammarPointPanel point={point} />
    </section>
  );
}

/** The full note view for a note-backed point. Its own component so the note query stays unconditional. */
function NoteBody({
  id,
}: { id: string }) {
  const {
    data, isLoading, error,
  } = useGrammarNote(id);
  if (isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (error) return <p className="text-destructive">{error.message}</p>;
  if (!data) return <p className="text-muted-foreground">Grammar note not found.</p>;
  return <GrammarNoteView note={data} />;
}
