import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Pencil } from "lucide-react";

import { SentenceListView } from "@/components/SentenceListView";
import { Button } from "@/components/ui/button";
import { useSentenceList } from "@/hooks/useSentenceLists";

export const Route = createFileRoute("/sentence-lists/$id/")({
  component: ViewSentenceListPage,
});

function ViewSentenceListPage() {
  const {
    id,
  } = Route.useParams();
  const {
    data, isLoading, error,
  } = useSentenceList(id);

  if (isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (error) return <p className="text-destructive">{error.message}</p>;
  if (!data) return <p className="text-muted-foreground">Sentence list not found.</p>;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          asChild
          variant="ghost"
          size="sm"
        >
          <Link to="/sentence-lists">
            <ArrowLeft className="size-4" />
            All sentence lists
          </Link>
        </Button>
        <Button
          asChild
          variant="outline"
          size="sm"
        >
          <Link
            to="/sentence-lists/$id/edit"
            params={{
              id,
            }}
          >
            <Pencil className="size-4" />
            Edit
          </Link>
        </Button>
      </div>

      <SentenceListView list={data} />
    </section>
  );
}
