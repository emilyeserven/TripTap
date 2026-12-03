import { useMemo, useState } from "react";

import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { SentenceListCard } from "@/components/SentenceListCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useSentenceLists } from "@/hooks/useSentenceLists";

export const Route = createFileRoute("/sentence-lists/")({
  component: SentenceListsPage,
});

function SentenceListsPage() {
  usePageTitle("Sentence lists");
  const {
    data: lists, isLoading, error,
  } = useSentenceLists();
  const [search, setSearch] = useState("");

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (lists ?? []).filter((l) => {
      if (!q) return true;
      return l.name.toLowerCase().includes(q) || (l.notes ?? "").toLowerCase().includes(q);
    });
  }, [lists, search]);

  const nothing = !isLoading && shown.length === 0;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            Named collections of sentences, pulled from both the sentence bank and your own
            sentences. Add sentences to a list from any sentence card, then practise a list as a
            shadowing session (sentences marked not shadowable are skipped).
          </p>
        </div>
        <Button asChild>
          <Link to="/sentence-lists/new">
            <Plus className="size-4" />
            New list
          </Link>
        </Button>
      </div>

      <Input
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder="Search sentence lists…"
        aria-label="Search sentence lists"
        className="max-w-sm"
      />

      {error ? <p className="text-destructive">{error.message}</p> : null}
      {isLoading ? <p className="text-muted-foreground">Loading…</p> : null}
      {nothing
        ? (
          <p className="text-muted-foreground">
            No sentence lists yet. Create one with “New list”.
          </p>
        )
        : null}

      <div className="space-y-4">
        {shown.map(list => (
          <SentenceListCard
            key={list.id}
            list={list}
          />
        ))}
      </div>
    </section>
  );
}
