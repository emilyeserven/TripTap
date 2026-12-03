import type { ShadowableFilter } from "@/lib/shadowable-filter";

import { useMemo, useState } from "react";

import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { MySentenceBulkDialog } from "@/components/MySentenceBulkDialog";
import { MySentenceCard } from "@/components/MySentenceCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSentences } from "@/hooks/useSentences";
import { matchesShadowableFilter, SHADOWABLE_FILTER_OPTIONS } from "@/lib/shadowable-filter";

/** The My Sentences view of the unified Sentences page: learner-produced rows + correction flow. */
export function MineSentencesView({
  needsCorrectionParam,
}: {
  /** Start with the needs-correction filter on (deep-linked from the attention inbox). */
  needsCorrectionParam?: boolean;
}) {
  const {
    data: mySentences, isLoading, error,
  } = useSentences({
    kind: "mine",
  });
  const [search, setSearch] = useState("");
  const [onlyNeedsCorrection, setOnlyNeedsCorrection] = useState(needsCorrectionParam ?? false);
  const [shadowableFilter, setShadowableFilter] = useState<ShadowableFilter>("all");

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (mySentences ?? []).filter((ms) => {
      if (onlyNeedsCorrection && !ms.needsCorrection) return false;
      if (!matchesShadowableFilter(ms, shadowableFilter)) return false;
      if (!q) return true;
      return ms.text.toLowerCase().includes(q)
        || (ms.translation ?? "").toLowerCase().includes(q)
        || (ms.correction ?? "").toLowerCase().includes(q);
    });
  }, [mySentences, search, onlyNeedsCorrection, shadowableFilter]);

  const nothing = !isLoading && shown.length === 0;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            Sentences you produced yourself — from the practice worksheet or logged here (e.g. ones you
            got wrong in an AI Lesson). Diff them against a correction and attach an explanation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild>
            <Link
              to="/sentences/new"
              search={{
                kind: "mine",
              }}
            >
              <Plus className="size-4" />
              New sentence
            </Link>
          </Button>
          <MySentenceBulkDialog />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <Input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search your sentences…"
          aria-label="Search my sentences"
          className="max-w-sm"
        />
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={onlyNeedsCorrection}
            onChange={e => setOnlyNeedsCorrection(e.target.checked)}
          />
          Needs correction only
        </label>
        <select
          aria-label="Filter by shadowability"
          className="
            rounded-md border bg-background px-2 py-1 text-sm
            text-muted-foreground
          "
          value={shadowableFilter}
          onChange={e => setShadowableFilter(e.target.value as ShadowableFilter)}
        >
          {SHADOWABLE_FILTER_OPTIONS.map(o => (
            <option
              key={o.value}
              value={o.value}
            >
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {error ? <p className="text-destructive">{error.message}</p> : null}
      {isLoading ? <p className="text-muted-foreground">Loading…</p> : null}
      {nothing
        ? (
          <p className="text-muted-foreground">
            No sentences yet. Add one with “New sentence”, paste several with “Bulk add”, or write your
            own on the Output tab of a practice sentence.
          </p>
        )
        : null}

      <div className="space-y-4">
        {shown.map(ms => (
          <MySentenceCard
            key={ms.id}
            mySentence={ms}
          />
        ))}
      </div>
    </section>
  );
}
