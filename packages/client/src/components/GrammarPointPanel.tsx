import type { GrammarPoint } from "@sentence-bank/types";

import { useState } from "react";

import { parseRenshuuGrammarId } from "@sentence-bank/types";
import { ExternalLink, Search } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUpdateGrammarPoint } from "@/hooks/useGrammarPoints";
import { useRenshuuGrammarSearch } from "@/hooks/useRenshuu";

/**
 * The fields only the master grammar type carries, editable on any grammar point's page: the link
 * to the matching renshuu.org grammar entry. The field takes Renshuu's id or a pasted page link
 * (only the id is stored), and "Find on Renshuu" searches by the point's title so an entry can be
 * linked in one click. The point's JLPT level (read from Renshuu once, when the link is saved) shows
 * under the link.
 */
export function GrammarPointPanel({
  point,
}: { point: GrammarPoint }) {
  const [draft, setDraft] = useState(point.renshuuGrammarId ?? "");
  const update = useUpdateGrammarPoint();
  const search = useRenshuuGrammarSearch();
  const trimmed = draft.trim();
  const next = trimmed ? parseRenshuuGrammarId(trimmed) : null;
  const invalid = trimmed !== "" && next === null;
  const dirty = !invalid && next !== point.renshuuGrammarId;
  const fieldId = `renshuu-grammar-${point.id}`;

  async function save(id: string | null) {
    try {
      await update.mutateAsync({
        id: point.id,
        input: {
          renshuuGrammarId: id,
        },
      });
      setDraft(id ?? "");
      toast.success(id ? "Linked to Renshuu" : "Renshuu link removed");
    }
    catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={fieldId}>Renshuu grammar (id or link, optional)</Label>
        <div className="flex max-w-xl flex-wrap gap-2">
          <Input
            id={fieldId}
            className="max-w-sm"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder="e.g. 184 or https://www.renshuu.org/grammar/184/"
            aria-invalid={invalid}
          />
          <Button
            variant="outline"
            onClick={() => void save(next)}
            disabled={!dirty || update.isPending}
          >
            Save
          </Button>
          <Button
            variant="ghost"
            onClick={() => search.mutate(point.title)}
            disabled={search.isPending}
          >
            <Search className="size-4" />
            Find on Renshuu
          </Button>
        </div>
        {invalid
          ? (
            <p className="text-sm text-destructive">
              Paste a Renshuu grammar id or a renshuu.org/grammar/… link.
            </p>
          )
          : null}
        {point.renshuuGrammarUrl
          ? (
            <a
              href={point.renshuuGrammarUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm underline"
            >
              Open on Renshuu
              <ExternalLink className="size-3.5" />
            </a>
          )
          : null}
        {point.jlpt
          ? <p className="text-sm text-muted-foreground">{`JLPT ${point.jlpt}`}</p>
          : null}
      </div>

      {search.data
        ? (
          <div className="max-w-xl space-y-2">
            {search.data.length === 0
              ? (
                <p className="text-sm text-muted-foreground">
                  {`Renshuu has no grammar entry for “${point.title}”. Search there and paste the link instead.`}
                </p>
              )
              : null}
            <ul
              className="
                divide-y rounded-md border
                empty:hidden
              "
            >
              {search.data.map(entry => (
                <li
                  key={entry.id}
                  className="flex items-center justify-between gap-3 p-2"
                >
                  <div className="min-w-0">
                    <p>
                      <span lang="ja">{entry.titleJapanese ?? entry.titleEnglish ?? `#${entry.id}`}</span>
                      {entry.titleJapanese && entry.titleEnglish
                        ? <span className="text-muted-foreground">{` · ${entry.titleEnglish}`}</span>
                        : null}
                    </p>
                    {entry.meaning
                      ? <p className="truncate text-sm text-muted-foreground">{entry.meaning}</p>
                      : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      asChild
                      variant="ghost"
                      size="sm"
                    >
                      <a
                        href={entry.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${entry.titleJapanese ?? entry.id} on Renshuu`}
                      >
                        <ExternalLink className="size-4" />
                      </a>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void save(entry.id)}
                      disabled={update.isPending || entry.id === point.renshuuGrammarId}
                    >
                      {entry.id === point.renshuuGrammarId ? "Linked" : "Link"}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )
        : null}
    </div>
  );
}
