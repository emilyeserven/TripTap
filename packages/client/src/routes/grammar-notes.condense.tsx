import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { GrammarCondenseReview } from "@/components/GrammarCondenseReview";
import { Button } from "@/components/ui/button";
import { useCondenseExport } from "@/hooks/useGrammarPoints";
import { usePageTitle } from "@/hooks/usePageTitle";

export const Route = createFileRoute("/grammar-notes/condense")({
  component: GrammarCondensePage,
});

/** The LLM condensing pass for new (AI-lesson) grammar points: copy, paste, review, apply. */
function GrammarCondensePage() {
  usePageTitle("Condense grammar");
  const {
    data, isLoading, error,
  } = useCondenseExport();

  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <Button
          asChild
          variant="ghost"
          size="sm"
        >
          <Link to="/grammar-notes">
            <ArrowLeft className="size-4" />
            Grammar
          </Link>
        </Button>
        <p className="text-sm text-muted-foreground">
          Grammar that arrived with AI lessons waits here as new. An LLM proposes which points repeat
          ones you already have, and you decide what happens to each.
        </p>
      </div>
      {error ? <p className="text-destructive">{error.message}</p> : null}
      {isLoading ? <p className="text-muted-foreground">Loading…</p> : null}
      {data ? <GrammarCondenseReview data={data} /> : null}
    </section>
  );
}
