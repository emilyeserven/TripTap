import type { Sentence, SentenceSortState } from "@sentence-bank/types";

import { useState } from "react";

import { SENTENCE_SORT_STATE_LABELS } from "@sentence-bank/types";
import { Archive, Check, CircleDashed, CircleCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useUpdateSentence } from "@/hooks/useSentences";
import { cn } from "@/lib/utils";

const OPTIONS: { state: SentenceSortState;
  hint: string; }[] = [
  {
    state: "kept",
    hint: "Worth having. It counts as part of your bank.",
  },
  {
    state: "set_aside",
    hint: "Not useful right now. Kept out of the way, never deleted.",
  },
  {
    state: "unsorted",
    hint: "You have not decided yet.",
  },
];

const ICONS = {
  unsorted: CircleDashed,
  kept: CircleCheck,
  set_aside: Archive,
} as const;

/**
 * The per-sentence sorted picker: an icon button that opens the three-way choice (kept / set aside /
 * unsorted). Mirrors {@link ./ShadowableToggle} so the two decisions read the same on a card.
 */
export function SortStateToggle({
  sentence,
  className,
}: {
  sentence: Pick<Sentence, "id" | "sortState">;
  className?: string;
}) {
  const update = useUpdateSentence();
  const [open, setOpen] = useState(false);
  const current = sentence.sortState;
  const label = SENTENCE_SORT_STATE_LABELS[current];
  const Icon = ICONS[current];

  const pick = (state: SentenceSortState) => {
    setOpen(false);
    if (state === current) return;
    update.mutate({
      id: sentence.id,
      input: {
        sortState: state,
      },
    });
  };

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={`${label}. Change sorting`}
          title={label}
          data-sort-state={current}
          className={cn(
            "size-7",
            current === "kept" && "text-primary",
            current !== "kept" && "text-muted-foreground",
            className,
          )}
        >
          <Icon className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-64 p-1"
      >
        <p className="px-2 py-1 text-xs font-medium text-muted-foreground">Sorting</p>
        {OPTIONS.map(opt => (
          <button
            key={opt.state}
            type="button"
            role="menuitemradio"
            aria-checked={opt.state === current}
            className="
              flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left
              text-sm
              hover:bg-accent
            "
            onClick={() => pick(opt.state)}
          >
            <Check
              className={cn("mt-0.5 size-4 shrink-0", opt.state !== current && `
                invisible
              `)}
            />
            <span>
              <span className="block">{SENTENCE_SORT_STATE_LABELS[opt.state]}</span>
              <span className="block text-xs text-muted-foreground">{opt.hint}</span>
            </span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
