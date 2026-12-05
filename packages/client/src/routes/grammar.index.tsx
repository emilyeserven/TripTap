import { useMemo, useState } from "react";

import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { GrammarItemRow } from "@/components/ai-lesson/GrammarItemRow";
import { GrammarNoteCard } from "@/components/GrammarNoteCard";
import { GrammarPointCard } from "@/components/GrammarPointCard";
import { Accordion } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAiLessonContent } from "@/hooks/useAiLessons";
import { useGrammarNotes } from "@/hooks/useGrammarNotes";
import { useGrammarPoints } from "@/hooks/useGrammarPoints";
import { usePageTitle } from "@/hooks/usePageTitle";
import { usageLabel } from "@/lib/grammar-notes";

export const Route = createFileRoute("/grammar/")({
  component: GrammarNotesPage,
});

function GrammarNotesPage() {
  usePageTitle("Grammar");
  const {
    data: notes, isLoading, error,
  } = useGrammarNotes();
  const [search, setSearch] = useState("");
  // Grammar from AI lessons that hasn't been through the condensing pass yet.
  const {
    data: newPoints,
  } = useGrammarPoints("new");

  // The tagging inbox: AI-lesson grammar items with no Grammar-source tag yet. Tagging one (via the
  // editor inside GrammarItemRow — the only tagging surface for AI-lesson grammar) makes it reachable
  // from a note and drops it from this inbox on refetch. This absorbed the retired /grammar page.
  const {
    data: aiContent,
  } = useAiLessonContent();
  const untagged = useMemo(
    () => (aiContent?.grammar ?? []).filter(g => !g.grammarTerms || g.grammarTerms.length === 0),
    [aiContent],
  );

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (notes ?? []).filter((n) => {
      if (!q) return true;
      return usageLabel(n).toLowerCase().includes(q) || (n.summary ?? "").toLowerCase().includes(q);
    });
  }, [notes, search]);

  // Settled points with no note behind them: AI-lesson grammar the condensing pass kept, and points
  // created through POST /api/grammar-points. They list alongside the notes, so the page shows the whole curated set from the master grammar table.
  const {
    data: settledPoints,
  } = useGrammarPoints("settled");
  const keptPoints = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (settledPoints ?? []).filter(p =>
      p.origin !== "note"
      && (!q || usageLabel(p).toLowerCase().includes(q) || (p.summary ?? "").toLowerCase().includes(q)));
  }, [settledPoints, search]);

  const nothing = !isLoading && shown.length === 0 && keptPoints.length === 0;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            Rich notes on grammar points from your Grammar channel — constructions, related grammar,
            resources, and every sentence that uses them.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {newPoints && newPoints.length > 0
            ? (
              <Button
                asChild
                variant="outline"
              >
                <Link to="/grammar/condense">
                  {`Condense ${newPoints.length} new`}
                </Link>
              </Button>
            )
            : null}
          <Button
            asChild
            variant="outline"
          >
            <Link to="/grammar/rules">Link rules</Link>
          </Button>
          <Button asChild>
            <Link to="/grammar/new">
              <Plus className="size-4" />
              New note
            </Link>
          </Button>
        </div>
      </div>

      <Input
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder="Search grammar notes…"
        aria-label="Search grammar notes"
        className="max-w-sm"
      />

      {error ? <p className="text-destructive">{error.message}</p> : null}
      {isLoading ? <p className="text-muted-foreground">Loading…</p> : null}
      {nothing
        ? (
          <p className="text-muted-foreground">
            No grammar notes yet. Create one with “New note”.
          </p>
        )
        : null}

      <div
        className="
          grid gap-4
          sm:grid-cols-2
        "
      >
        {shown.map(note => (
          <GrammarNoteCard
            key={note.id}
            note={note}
          />
        ))}
        {keptPoints.map(point => (
          <GrammarPointCard
            key={point.id}
            point={point}
          />
        ))}
      </div>

      {untagged.length > 0
        ? (
          <div className="space-y-2">
            <div>
              <h2 className="text-lg font-semibold">Untagged from AI lessons</h2>
              <p className="text-sm text-muted-foreground">
                {`${untagged.length} grammar ${untagged.length === 1 ? "pattern" : "patterns"} without
                a Grammar-source tag yet — tag one to link it into a note.`}
              </p>
            </div>
            <Accordion
              type="single"
              collapsible
              className="w-full"
            >
              {untagged.map(g => (
                <GrammarItemRow
                  key={g.id}
                  grammar={g}
                  aiLesson={{
                    slug: g.aiLessonSlug,
                    title: g.aiLessonTitle,
                  }}
                />
              ))}
            </Accordion>
          </div>
        )
        : null}
    </section>
  );
}
