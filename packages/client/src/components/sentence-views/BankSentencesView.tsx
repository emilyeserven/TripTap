import type { TrustFilters } from "@/lib/sentence-trust";
import type { ShadowableFilter } from "@/lib/shadowable-filter";
import type { Sentence } from "@sentence-bank/types";

import { useMemo, useState } from "react";

import { deckNamesFromTags, hasDeckTag } from "@sentence-bank/types";
import { ChevronDown, Download, Plus } from "lucide-react";

import { uniqueAiLessons } from "@/components/ai-lesson/ai-lesson-filter-utils";
import { FuriganaScope } from "@/components/ai-lesson/FuriganaScope";
import { FuriganaToggle } from "@/components/ai-lesson/FuriganaToggle";
import { matches } from "@/components/ai-lesson/search";
import { SourceCard } from "@/components/ai-lesson/SourceCard";
import { RenshuuImportDialog } from "@/components/RenshuuImportDialog";
import { SentenceCard } from "@/components/SentenceCard";
import { SentenceFilters } from "@/components/SentenceFilters";
import { SentenceForm } from "@/components/SentenceForm";
import { TatoebaImportDialog } from "@/components/TatoebaImportDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useAiLessonContent } from "@/hooks/useAiLessons";
import { useBackfillFurigana, useSentences } from "@/hooks/useSentences";
import { useSources } from "@/hooks/useSources";
import { useThemes } from "@/hooks/useThemes";
import { dedupeGrammarTags, grammarTermsOf } from "@/lib/grammar-links";
import {
  AUTHORSHIP_FILTER_OPTIONS,
  hasTrustFilter,
  matchesTrustFilters,
  NO_TRUST_FILTERS,
  SORT_STATE_FILTER_OPTIONS,
  TEXT_LEVEL_FILTER_OPTIONS,
} from "@/lib/sentence-trust";
import { matchesShadowableFilter, SHADOWABLE_FILTER_OPTIONS } from "@/lib/shadowable-filter";
import { matchesSourceFilter, sourceFilterOptions } from "@/lib/source-options";

/** The bank view of the unified Sentences page: reference examples + AI-Lesson-mined sentences. */
export function BankSentencesView({
  sourceParam,
}: {
  /** Pre-selected source filter (deep-linked from a source page). */
  sourceParam?: string;
}) {
  const {
    data: sentences, isLoading, error,
  } = useSentences({
    kind: "bank",
  });
  const backfillFurigana = useBackfillFurigana();
  const {
    data: sources,
  } = useSources();
  const {
    data: themes,
  } = useThemes();
  const sourceName = (id: string | null) =>
    (id ? sources?.find(s => s.id === id)?.name ?? null : null);

  const {
    data: content,
  } = useAiLessonContent();
  const aiLessonSentences = useMemo(() => content?.sentences ?? [], [content]);
  const aiLessons = useMemo(() => uniqueAiLessons(aiLessonSentences), [aiLessonSentences]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [tatoebaOpen, setTatoebaOpen] = useState(false);
  const [renshuuOpen, setRenshuuOpen] = useState(false);
  const [editing, setEditing] = useState<Sentence | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all"); // "all" | "mine" | AI Lesson slug
  const [sourceFilter, setSourceFilter] = useState(sourceParam ?? "all");
  const [grammarTag, setGrammarTag] = useState("all"); // "all" | grammar-tag id
  const [deckFilter, setDeckFilter] = useState("all"); // "all" | migaku deck name
  const [themeFilter, setThemeFilter] = useState("all"); // "all" | theme id
  const [shadowableFilter, setShadowableFilter] = useState<ShadowableFilter>("all");
  const [trustFilters, setTrustFilters] = useState<TrustFilters>(NO_TRUST_FILTERS);

  const manual = sentences ?? [];

  // Grammar-tag filter options: every Grammar source tag in use across manual + AI Lesson sentences.
  const grammarTagOptions = useMemo(() => {
    const tags = dedupeGrammarTags([
      ...manual.flatMap(grammarTermsOf),
      ...aiLessonSentences.flatMap(s => s.grammarTerms ?? []),
    ]);
    return [
      {
        value: "all",
        label: "All grammar tags",
      },
      ...tags.map(t => ({
        value: t.id,
        label: t.name,
      })),
    ];
  }, [manual, aiLessonSentences]);

  const aiLessonOptions = useMemo(() => {
    const opts = [{
      value: "all",
      label: "All AI Lessons",
    }];
    if (manual.length > 0) {
      opts.push({
        value: "mine",
        label: "Yours",
      });
    }
    for (const l of aiLessons) {
      opts.push({
        value: l.slug,
        label: l.title,
      });
    }
    return opts;
  }, [manual.length, aiLessons]);

  const sourceOptions = useMemo(() => sourceFilterOptions(sources), [sources]);
  const themeOptions = useMemo(() => [
    {
      value: "all",
      label: "All themes",
    },
    ...(themes ?? []).map(t => ({
      value: t.id,
      label: t.name,
    })),
  ], [themes]);

  // Migaku deck options: every `deck:*` tag in use across the manual (bank) sentences.
  const deckOptions = useMemo(() => {
    const names = new Set<string>();
    for (const s of manual) {
      for (const name of deckNamesFromTags(s.tags)) names.add(name);
    }
    return [
      {
        value: "all",
        label: "All decks",
      },
      ...[...names].sort().map(name => ({
        value: name,
        label: name,
      })),
    ];
  }, [manual]);

  // Selecting a source matches everything nested under it too (a magazine covers its pages).
  const bySource = matchesSourceFilter(sources, sourceFilter);
  const byDeck = (tags: string | null) => deckFilter === "all" || hasDeckTag(tags, deckFilter);
  const byGrammarTag = (terms: { id: string }[]) =>
    grammarTag === "all" || terms.some(t => t.id === grammarTag);
  const manualShown = filter === "all" || filter === "mine"
    ? manual.filter(s =>
      bySource(s.sourceId)
      && byDeck(s.tags)
      && (themeFilter === "all" || (s.themeIds ?? []).includes(themeFilter))
      && byGrammarTag(grammarTermsOf(s))
      && matchesShadowableFilter(s, shadowableFilter)
      && matchesTrustFilters(s, trustFilters, sources)
      && matches(search, s.text, s.translation, s.source, s.tags, s.notes))
    : [];
  // AI-Lesson-mined sentences carry no source/deck/theme tag, shadowable flag or trust facts, so those
  // filters hide them.
  const aiLessonShown = (themeFilter !== "all" || shadowableFilter !== "all" || sourceFilter !== "all" || deckFilter !== "all" || hasTrustFilter(trustFilters)
    ? []
    : filter === "mine"
      ? []
      : filter === "all" ? aiLessonSentences : aiLessonSentences.filter(s => s.aiLessonSlug === filter))
    .filter(s => byGrammarTag(s.grammarTerms ?? []) && matches(search, s.jp, s.en, s.where));

  const nothing = !isLoading && manualShown.length === 0 && aiLessonShown.length === 0;

  return (
    <section className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">Reference sentences from every source, plus those mined from AI Lessons. Filter by who wrote them and whether you have sorted them.</p>
        </div>
        <div className="flex items-center gap-4">
          <FuriganaToggle />
          <Button
            variant="outline"
            onClick={() => backfillFurigana.mutate()}
            disabled={backfillFurigana.isPending}
            title="Generate furigana for sentences that don't have it yet"
          >
            {backfillFurigana.isPending
              ? "Generating…"
              : backfillFurigana.data
                ? `Furigana +${backfillFurigana.data.updated}`
                : "Generate furigana"}
          </Button>
          <div className="flex items-center gap-1">
            <Dialog
              open={dialogOpen}
              onOpenChange={setDialogOpen}
            >
              <DialogTrigger asChild>
                <Button>
                  <Plus className="size-4" />
                  New sentence
                </Button>
              </DialogTrigger>
              <DialogContent
                className="
                  max-h-[85vh] overflow-y-auto
                  sm:max-w-2xl
                "
              >
                <DialogHeader>
                  <DialogTitle>New sentence</DialogTitle>
                </DialogHeader>
                <SentenceForm onSuccess={() => setDialogOpen(false)} />
              </DialogContent>
            </Dialog>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="More sentence options"
                >
                  <ChevronDown className="size-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="w-56 p-1"
              >
                <button
                  type="button"
                  onClick={() => setTatoebaOpen(true)}
                  className="
                    flex w-full items-center gap-2 rounded-sm px-2 py-1.5
                    text-sm
                    hover:bg-muted
                  "
                >
                  <Download className="size-4" />
                  Import from Tatoeba
                </button>
                <button
                  type="button"
                  onClick={() => setRenshuuOpen(true)}
                  className="
                    flex w-full items-center gap-2 rounded-sm px-2 py-1.5
                    text-sm
                    hover:bg-muted
                  "
                >
                  <Download className="size-4" />
                  Import from Renshuu
                </button>
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </div>

      <TatoebaImportDialog
        open={tatoebaOpen}
        onOpenChange={setTatoebaOpen}
      />

      <RenshuuImportDialog
        open={renshuuOpen}
        onOpenChange={setRenshuuOpen}
      />

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent
          className="
            max-h-[85vh] overflow-y-auto
            sm:max-w-2xl
          "
        >
          <DialogHeader>
            <DialogTitle>Edit sentence</DialogTitle>
          </DialogHeader>
          {editing
            ? (
              <SentenceForm
                sentence={editing}
                onSuccess={() => setEditing(null)}
              />
            )
            : null}
        </DialogContent>
      </Dialog>

      <Input
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder="Search sentences…"
        aria-label="Search sentences"
      />

      <SentenceFilters
        sections={[
          {
            key: "aiLesson",
            label: "AI Lesson",
            value: filter,
            onChange: setFilter,
            options: aiLessonOptions,
          },
          {
            key: "source",
            label: "Origin",
            value: sourceFilter,
            onChange: setSourceFilter,
            options: sourceOptions,
          },
          {
            key: "grammar",
            label: "Grammar tag",
            value: grammarTag,
            onChange: setGrammarTag,
            options: grammarTagOptions,
          },
          {
            key: "theme",
            label: "Theme",
            value: themeFilter,
            onChange: setThemeFilter,
            options: themeOptions,
          },
          {
            key: "deck",
            label: "Migaku deck",
            value: deckFilter,
            onChange: setDeckFilter,
            options: deckOptions,
          },
          {
            key: "sorted",
            label: "Sorted",
            value: trustFilters.sortState,
            onChange: v => setTrustFilters(f => ({
              ...f,
              sortState: v as TrustFilters["sortState"],
            })),
            options: SORT_STATE_FILTER_OPTIONS,
          },
          {
            key: "writtenBy",
            label: "Written by",
            value: trustFilters.authorship,
            onChange: v => setTrustFilters(f => ({
              ...f,
              authorship: v as TrustFilters["authorship"],
            })),
            options: AUTHORSHIP_FILTER_OPTIONS,
          },
          {
            key: "textLevel",
            label: "Text level",
            value: trustFilters.textLevel,
            onChange: v => setTrustFilters(f => ({
              ...f,
              textLevel: v as TrustFilters["textLevel"],
            })),
            options: TEXT_LEVEL_FILTER_OPTIONS,
          },
          {
            key: "shadowable",
            label: "Shadowing",
            value: shadowableFilter,
            onChange: v => setShadowableFilter(v as ShadowableFilter),
            options: SHADOWABLE_FILTER_OPTIONS,
          },
        ]}
      />

      {error ? <p className="text-destructive">{error.message}</p> : null}
      {isLoading ? <p className="text-muted-foreground">Loading…</p> : null}
      {nothing ? <p className="text-muted-foreground">No matching sentences.</p> : null}

      <FuriganaScope>
        <div className="space-y-4">
          {manualShown.map(s => (
            <SentenceCard
              key={s.id}
              sentence={s}
              showTranslation={false}
              sourceName={sourceName(s.sourceId)}
              onEdit={setEditing}
              allowFuriganaEdit={false}
              onGrammarTagClick={setGrammarTag}
            />
          ))}
          {aiLessonShown.map(s => (
            <SourceCard
              key={s.id}
              sentence={s}
              aiLesson={{
                slug: s.aiLessonSlug,
                title: s.aiLessonTitle,
              }}
              onTagClick={setGrammarTag}
            />
          ))}
        </div>
      </FuriganaScope>
    </section>
  );
}
