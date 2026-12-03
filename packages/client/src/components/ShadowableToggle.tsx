import type { Sentence, ShadowableState } from "@sentence-bank/types";

import { useState } from "react";

import {
  effectiveShadowable,
  shadowableFromState,
  stateFromShadowable,
} from "@sentence-bank/types";
import { Check, HeadphoneOff, Headphones } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useUpdateSentence } from "@/hooks/useSentences";
import { shadowableLabel } from "@/lib/shadowable-filter";
import { cn } from "@/lib/utils";

const OPTIONS: { state: ShadowableState;
  label: string;
  hint: string; }[] = [
  {
    state: "yes",
    label: "Shadowable",
    hint: "Natural enough to practise aloud.",
  },
  {
    state: "no",
    label: "Not shadowable",
    hint: "Skipped when a list is practised as a shadowing session.",
  },
  {
    state: "unset",
    label: "Undecided",
    hint: "No call made yet.",
  },
];

/**
 * The per-sentence shadowable picker: an icon button that opens a three-way choice (shadowable /
 * not shadowable / undecided). The icon reflects the effective state, so an undecided, uncorrected
 * mine-kind sentence shows as not shadowable, but muted, since nobody has actually decided.
 */
export function ShadowableToggle({
  sentence,
  className,
}: {
  sentence: Pick<Sentence, "id" | "kind" | "shadowable" | "correction">;
  className?: string;
}) {
  const update = useUpdateSentence();
  const [open, setOpen] = useState(false);
  const current = stateFromShadowable(sentence.shadowable);
  const effective = effectiveShadowable(sentence);
  const label = shadowableLabel(sentence);
  const Icon = effective === false ? HeadphoneOff : Headphones;

  const pick = (state: ShadowableState) => {
    setOpen(false);
    if (state === current) return;
    update.mutate({
      id: sentence.id,
      input: {
        shadowable: shadowableFromState(state),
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
          aria-label={`${label}. Change shadowability`}
          title={label}
          data-state-shadowable={current}
          className={cn(
            "size-7",
            sentence.shadowable === true && "text-primary",
            sentence.shadowable === false && "text-destructive",
            sentence.shadowable === null && "text-muted-foreground",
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
        <p className="px-2 py-1 text-xs font-medium text-muted-foreground">Shadowing</p>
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
              <span className="block">{opt.label}</span>
              <span className="block text-xs text-muted-foreground">
                {opt.state === "unset" && sentence.kind === "mine" && !sentence.correction?.trim()
                  ? "Your uncorrected sentences count as not shadowable."
                  : opt.hint}
              </span>
            </span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
