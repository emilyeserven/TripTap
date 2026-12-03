import type { VocabFilters } from "@/lib/vocab-filter";
import type { VocabTab } from "@/lib/vocab-queue";
import type { VocabItem } from "@sentence-bank/types";

import { useMemo, useState } from "react";

import { isBlockedWord, isSameWord } from "@sentence-bank/types";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { AiLessonFilterChips } from "@/components/ai-lesson/ai-lesson-filter";
import { uniqueAiLessons } from "@/components/ai-lesson/ai-lesson-filter-utils";
import { FuriganaScope } from "@/components/ai-lesson/FuriganaScope";
import { FuriganaToggle } from "@/components/ai-lesson/FuriganaToggle";
import { matches, sortLevels } from "@/components/ai-lesson/search";
import { VocabCard } from "@/components/ai-lesson/VocabCard";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VocabBlocklistPanel } from "@/components/VocabBlocklistPanel";
import { VocabFilterBar } from "@/components/VocabFilterBar";
import { VocabForm } from "@/components/VocabForm";
import { VocabQueueView } from "@/components/VocabQueueView";
import { useAiLessonContent, useUpdateVocabRenshuu } from "@/hooks/useAiLessons";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useSources } from "@/hooks/useSources";
import { useDeleteVocab, useVocab } from "@/hooks/useVocab";
import { useOfferWords, useVocabBlocklist } from "@/hooks/useVocabQueue";
import { filterAiLessonVocab } from "@/lib/vocab-filter";
import { parseVocabTab, splitQueue } from "@/lib/vocab-queue";

export const Route = createFileRoute("/vocabulary")({
  validateSearch: (search: Record<string, unknown>): { tab?: VocabTab } => ({
    tab: parseVocabTab(search.tab),
  }),
  component: VocabularyPage,
});

const DEFAULT_FILTERS: VocabFilters = {
  search: "",
  scope: "lessons",
  aiLesson: "all",
  level: "all",
  category: "all",
  renshuu: "all",
};

const TAB_LABELS: Record<VocabTab, string> = {
  "to-add": "To add to Renshuu",
  "not-in-renshuu": "Not in Renshuu",
  "added": "Added",
  "ejected": "Ejected",
  "lessons": "AI lesson words",
};

/** An AI-lesson word as the queue's intake wants it. */
const toOffer = (v: VocabItem) => ({
  term: v.jp,
  reading: v.yomi || null,
  meaning: v.en || null,
});

function VocabularyPage() {
  usePageTitle("Vocabulary");
  const {
    tab = "to-add",
  } = Route.useSearch();
  const navigate = Route.useNavigate();

  const {
    data, isLoading, error,
  } = useAiLessonContent();
  const updateVocab = useUpdateVocabRenshuu();

  const {
    data: standalone,
  } = useVocab();
  const {
    data: blocklist,
  } = useVocabBlocklist();
  const deleteVocab = useDeleteVocab();
  const offer = useOfferWords();
  const {
    data: sources,
  } = useSources();
  const sourceName = (id: string | null) =>
    (id ? sources?.find(s => s.id === id)?.name ?? null : null);

  const items = useMemo(() => data?.vocab ?? [], [data]);
  const bank = useMemo(() => standalone ?? [], [standalone]);
  const aiLessons = useMemo(() => uniqueAiLessons(items), [items]);
  const levels = useMemo(() => sortLevels(items.map(v => v.lvl)), [items]);
  const categories = useMemo(() => [...new Set(items.map(v => v.cat))].sort(), [items]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [filters, setFilters] = useState<VocabFilters>(DEFAULT_FILTERS);
  const patchFilters = (patch: Partial<VocabFilters>) =>
    setFilters(f => ({
      ...f,
      ...patch,
    }));

  const queue = useMemo(() => splitQueue(bank), [bank]);
  const aiLessonShown = filterAiLessonVocab(items, filters);
  const counts: Record<VocabTab, number> = {
    "to-add": queue["to-add"].length,
    "not-in-renshuu": queue["not-in-renshuu"].length,
    "added": queue.added.length,
    "ejected": queue.ejected.length,
    "lessons": items.length,
  };

  /** Why an AI-lesson word can't be queued, or null when it can. */
  const queueBlocker = (v: VocabItem): string | null => {
    const word = toOffer(v);
    if (isBlockedWord(blocklist ?? [], word)) return "Blocked";
    const known = bank.find(b => isSameWord(b, word));
    if (!known) return v.renshuuAdded ? "In Renshuu" : null;
    return known.queueState === "queued" ? "In queue" : known.queueState === "added" ? "In Renshuu" : "Blocked";
  };
  const queueable = aiLessonShown.filter(v => queueBlocker(v) === null);

  const queueWords = (words: VocabItem[]) => offer.mutate(words.map(toOffer), {
    onSuccess: ({
      created, skipped,
    }) => toast.success(
      `Queued ${created.length} word${created.length === 1 ? "" : "s"}`
      + (skipped.length ? `, skipped ${skipped.length} already known or blocked` : ""),
    ),
    onError: err => toast.error(err.message),
  });

  return (
    <FuriganaScope>
      <section className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            Renshuu is where vocabulary is studied. This is the queue of words on their way there.
          </p>
          <div className="flex items-center gap-4">
            <FuriganaToggle />
            <Dialog
              open={dialogOpen}
              onOpenChange={setDialogOpen}
            >
              <DialogTrigger asChild>
                <Button>
                  <Plus className="size-4" />
                  New vocab
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                  <DialogTitle>New vocab</DialogTitle>
                </DialogHeader>
                <VocabForm onSuccess={() => setDialogOpen(false)} />
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <Tabs
          value={tab}
          onValueChange={v => void navigate({
            search: {
              tab: v as VocabTab,
            },
          })}
        >
          <TabsList className="h-auto flex-wrap">
            {(Object.keys(TAB_LABELS) as VocabTab[]).map(t => (
              <TabsTrigger
                key={t}
                value={t}
              >
                {`${TAB_LABELS[t]} (${counts[t]})`}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <Input
          value={filters.search}
          onChange={e => patchFilters({
            search: e.target.value,
          })}
          placeholder="Search words, readings, meanings…"
          aria-label="Search vocabulary"
        />

        {tab === "lessons"
          ? (
            <>
              <VocabFilterBar
                filters={filters}
                onPatch={patchFilters}
                levels={levels}
                categories={categories}
              />
              <AiLessonFilterChips
                aiLessons={aiLessons}
                value={filters.aiLesson}
                onChange={aiLesson => patchFilters({
                  aiLesson,
                })}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={queueable.length === 0 || offer.isPending}
                  onClick={() => queueWords(queueable)}
                >
                  {`Queue ${queueable.length} shown`}
                </Button>
                <span className="text-sm text-muted-foreground">
                  {`${aiLessonShown.length} of ${items.length} AI lesson words. Queue the ones you want in Renshuu.`}
                </span>
              </div>
              {isLoading ? <p className="text-muted-foreground">Loading…</p> : null}
              {error ? <p className="text-destructive">{error.message}</p> : null}
              <div
                className="
                  grid gap-3
                  sm:grid-cols-2
                  lg:grid-cols-3
                "
              >
                {aiLessonShown.map((v) => {
                  const blocker = queueBlocker(v);
                  return (
                    <div
                      key={v.id}
                      className="space-y-1"
                    >
                      <VocabCard
                        vocab={v}
                        aiLesson={{
                          slug: v.aiLessonSlug,
                          title: v.aiLessonTitle,
                        }}
                        onRenshuuChange={patch => updateVocab.mutate({
                          id: v.id,
                          patch,
                        })}
                      />
                      {blocker
                        ? (
                          <p
                            className="
                              text-center text-xs text-muted-foreground
                            "
                          >{blocker}
                          </p>
                        )
                        : (
                          <button
                            type="button"
                            onClick={() => queueWords([v])}
                            className="
                              block w-full text-center text-xs text-blue-700
                              hover:underline
                            "
                          >
                            Queue for Renshuu
                          </button>
                        )}
                    </div>
                  );
                })}
              </div>
              {!isLoading && aiLessonShown.length === 0
                ? <p className="text-muted-foreground">No matching vocabulary.</p>
                : null}
            </>
          )
          : (
            <>
              <VocabQueueView
                tab={tab}
                words={queue[tab].filter(v =>
                  matches(filters.search, v.term, v.reading, v.meaning, v.tags, v.notes))}
                sourceName={sourceName}
                onDelete={(id) => {
                  if (globalThis.confirm("Delete this vocab entry?")) deleteVocab.mutate(id);
                }}
              />
              {tab === "ejected" ? <VocabBlocklistPanel /> : null}
            </>
          )}
      </section>
    </FuriganaScope>
  );
}
