import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBlockWord, useUnblockWord, useVocabBlocklist } from "@/hooks/useVocabQueue";

/**
 * The blocklist behind the Ejected tab: every word no source may queue. Ejecting a word adds it
 * here; this panel also blocks a word that was never queued, and lifts a block.
 */
export function VocabBlocklistPanel() {
  const {
    data: entries,
  } = useVocabBlocklist();
  const block = useBlockWord();
  const unblock = useUnblockWord();
  const [term, setTerm] = useState("");
  const [reading, setReading] = useState("");
  const [reason, setReason] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!term.trim()) return;
    block.mutate({
      term: term.trim(),
      reading: reading.trim() || null,
      reason: reason.trim() || null,
    }, {
      onSuccess: () => {
        setTerm("");
        setReading("");
        setReason("");
      },
    });
  };

  return (
    <section
      aria-label="Blocklist"
      className="space-y-3 rounded-lg border p-4"
    >
      <div>
        <h2 className="font-semibold">{`Blocklist (${entries?.length ?? 0})`}</h2>
        <p className="text-sm text-muted-foreground">
          Blocked words are your “won’t study” list: they are skipped whenever a lesson, capture or import tries to queue them, and i+1 sentence suggestions never count them as new.
        </p>
      </div>

      <form
        onSubmit={submit}
        className="flex flex-wrap items-center gap-2"
      >
        <Input
          value={term}
          onChange={e => setTerm(e.target.value)}
          placeholder="Word"
          aria-label="Word to block"
          className="w-40"
        />
        <Input
          value={reading}
          onChange={e => setReading(e.target.value)}
          placeholder="Reading (optional)"
          aria-label="Reading"
          className="w-44"
        />
        <Input
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="Why (optional)"
          aria-label="Reason"
          className="w-52"
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={!term.trim() || block.isPending}
        >
          Block word
        </Button>
      </form>
      {block.isError ? <p className="text-sm text-destructive">{block.error.message}</p> : null}

      {entries?.length
        ? (
          <ul className="divide-y text-sm">
            {entries.map(entry => (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-3 py-1.5"
              >
                <span>
                  <span className="font-medium">{entry.term}</span>
                  {entry.reading ? <span className="text-muted-foreground">{` (${entry.reading})`}</span> : null}
                  {entry.reason ? <span className="text-muted-foreground">{` · ${entry.reason}`}</span> : null}
                </span>
                <button
                  type="button"
                  onClick={() => unblock.mutate(entry.id)}
                  className="
                    text-xs text-blue-700
                    hover:underline
                  "
                >
                  Unblock
                </button>
              </li>
            ))}
          </ul>
        )
        : null}
    </section>
  );
}
