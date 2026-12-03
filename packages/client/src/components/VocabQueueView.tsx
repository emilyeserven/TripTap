import type { VocabTab } from "@/lib/vocab-queue";
import type { Vocab } from "@sentence-bank/types";

import { useState } from "react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { VocabBankCard } from "@/components/VocabBankCard";
import {
  useCheckRenshuu,
  useEjectVocab,
  useMarkVocabAdded,
  useRestoreVocab,
  useSetRenshuuStatus,
} from "@/hooks/useVocabQueue";
import { toRenshuuVocabText } from "@/lib/renshuu";

type QueueTab = Exclude<VocabTab, "lessons">;

/** The server caps a bulk queue action at 200 ids. */
const BULK_LIMIT = 200;

const EMPTY: Record<QueueTab, string> = {
  "to-add": "Nothing waiting to go into Renshuu.",
  "not-in-renshuu": "No words flagged as missing from Renshuu's dictionary.",
  "added": "No words marked as added yet.",
  "ejected": "No ejected words.",
};

const INTRO: Record<QueueTab, string> = {
  "to-add": "Copy these into Renshuu's bulk word import, then mark them as added. If Renshuu can't find a word, flag it as not in Renshuu.",
  "not-in-renshuu": "Renshuu's dictionary doesn't have these, so they need adding there by hand.",
  "added": "Words that are in Renshuu now. They stay here so sentence links keep working.",
  "ejected": "Words you decided not to study. They are on the blocklist, so nothing can queue them again.",
};

function CardAction({
  label, onClick, tone = "default",
}: { label: string;
  onClick: () => void;
  tone?: "default" | "danger"; }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`
        text-xs
        hover:underline
        ${tone === "danger" ? "text-destructive" : "text-blue-700"}
      `}
    >
      {label}
    </button>
  );
}

/**
 * One tab of the Renshuu queue. Words move between tabs through the actions here; nothing is ever
 * written to Renshuu itself — the learner pastes the copied list there.
 */
export function VocabQueueView({
  tab, words, sourceName, onDelete,
}: {
  tab: QueueTab;
  /** The words filed under this tab, already narrowed by the page's search. */
  words: Vocab[];
  sourceName: (id: string | null) => string | null;
  onDelete: (id: string) => void;
}) {
  const markAdded = useMarkVocabAdded();
  const eject = useEjectVocab();
  const restore = useRestoreVocab();
  const setStatus = useSetRenshuuStatus();
  const check = useCheckRenshuu();
  const [copyText, setCopyText] = useState<string | null>(null);

  const batch = words.slice(0, BULK_LIMIT);
  const ids = batch.map(w => w.id);

  const copy = async () => {
    const text = toRenshuuVocabText(batch);
    setCopyText(text);
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Copied ${batch.length} word${batch.length === 1 ? "" : "s"} for Renshuu`);
    }
    catch {
      toast.message("Couldn't reach the clipboard. Copy the list from the box below.");
    }
  };

  const runCheck = () => check.mutate(ids, {
    onSuccess: ({
      checked, unreadable,
    }) => {
      const studying = checked.filter(w => w.renshuuStatus === "studying").length;
      const missing = checked.filter(w => w.renshuuStatus === "not_found").length;
      toast.success(
        `Checked ${checked.length}: ${studying} already studying, ${missing} not in Renshuu`
        + (unreadable ? `, ${unreadable} couldn't be read` : ""),
      );
    },
    onError: err => toast.error(err.message),
  });

  const actionsFor = (w: Vocab) => {
    if (tab === "added" || tab === "ejected") {
      return (
        <CardAction
          label={tab === "ejected" ? "Restore to queue" : "Back to queue"}
          onClick={() => restore.mutate(w.id)}
        />
      );
    }
    return (
      <>
        <CardAction
          label={tab === "to-add" ? "Mark added" : "Added by hand"}
          onClick={() => markAdded.mutate([w.id])}
        />
        {tab === "to-add"
          ? (
            <CardAction
              label="Not in Renshuu"
              onClick={() => setStatus.mutate({
                id: w.id,
                status: "not_found",
              })}
            />
          )
          : (
            <CardAction
              label="Renshuu has it"
              onClick={() => setStatus.mutate({
                id: w.id,
                status: "available",
              })}
            />
          )}
        <CardAction
          label="Eject"
          tone="danger"
          onClick={() => eject.mutate(w.id)}
        />
      </>
    );
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{INTRO[tab]}</p>

      {tab === "to-add" && words.length > 0
        ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                onClick={() => void copy()}
              >
                {`Copy ${batch.length} for Renshuu`}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={markAdded.isPending}
                onClick={() => {
                  if (globalThis.confirm(`Mark ${batch.length} word${batch.length === 1 ? "" : "s"} as added to Renshuu?`)) {
                    markAdded.mutate(ids);
                    setCopyText(null);
                  }
                }}
              >
                {`Mark ${batch.length} as added`}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={check.isPending}
                onClick={runCheck}
              >
                {check.isPending ? "Checking…" : "Check with Renshuu"}
              </Button>
              {words.length > BULK_LIMIT
                ? (
                  <span className="text-xs text-muted-foreground">
                    {`Working on the first ${BULK_LIMIT} of ${words.length}.`}
                  </span>
                )
                : null}
            </div>
            {copyText === null
              ? null
              : (
                <Textarea
                  readOnly
                  value={copyText}
                  aria-label="Words to paste into Renshuu"
                  className="max-h-48 font-mono text-sm"
                  onFocus={e => e.currentTarget.select()}
                />
              )}
          </div>
        )
        : null}

      {words.length === 0
        ? <p className="text-muted-foreground">{EMPTY[tab]}</p>
        : (
          <div
            className="
              grid gap-3
              sm:grid-cols-2
              lg:grid-cols-3
            "
          >
            {words.map(w => (
              <VocabBankCard
                key={w.id}
                vocab={w}
                sourceName={sourceName(w.sourceId)}
                onDelete={onDelete}
                actions={actionsFor(w)}
              />
            ))}
          </div>
        )}
    </div>
  );
}
