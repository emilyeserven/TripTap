import type { Vocab } from "@sentence-bank/types";
import type { ReactNode } from "react";

import { Link } from "@tanstack/react-router";
import { Camera } from "lucide-react";

import { AddToBasketButton } from "@/components/AddToBasketButton";
import { Card, CardContent } from "@/components/ui/card";
import { VocabBankCardMedia } from "@/components/VocabBankCardMedia";

interface VocabBankCardProps {
  vocab: Vocab;
  /** Resolved taxonomy source name, when the vocab references one. */
  sourceName?: string | null;
  /** Vocab has no edit page, so (per the delete-only-on-edit-page convention) this is the one listing
   * that keeps a delete — callers guard it with a confirm to avoid accidental deletion. */
  onDelete?: (id: string) => void;
  /** Queue actions (mark added, eject, restore…) shown along the bottom of the card. */
  actions?: ReactNode;
}

/** A single standalone vocab entry (term / reading / meaning), peer of {@link SentenceCard}. */
export function VocabBankCard({
  vocab: v, sourceName, onDelete, actions,
}: VocabBankCardProps) {
  const meta = [sourceName, v.page ? `p. ${v.page}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-start justify-between gap-2">
              <p className="text-lg font-semibold">{v.term}</p>
              <div className="flex shrink-0 items-center gap-2">
                <AddToBasketButton
                  item={{
                    kind: "vocab",
                    id: v.id,
                    term: v.term,
                    reading: v.reading,
                    meaning: v.meaning,
                  }}
                />
                {onDelete
                  ? (
                    <button
                      type="button"
                      onClick={() => onDelete(v.id)}
                      className="
                        text-xs text-destructive
                        hover:underline
                      "
                    >
                      Delete
                    </button>
                  )
                  : null}
              </div>
            </div>
            {v.reading ? <p className="text-sm text-muted-foreground">{v.reading}</p> : null}
            {v.meaning ? <p className="text-sm">{v.meaning}</p> : null}
            <div
              className="
                flex flex-wrap items-center gap-2 text-xs text-muted-foreground
              "
            >
              {meta ? <span>{meta}</span> : null}
              {v.captureId
                ? (
                  <Link
                    to="/captures/$id"
                    params={{
                      id: v.captureId,
                    }}
                    className="
                      inline-flex items-center gap-1
                      hover:text-blue-700
                    "
                  >
                    <Camera className="size-3" />
                    Capture
                  </Link>
                )
                : null}
            </div>
            {actions ? <div className="flex flex-wrap gap-2 pt-1">{actions}</div> : null}
          </div>
          <VocabBankCardMedia vocab={v} />
        </div>
      </CardContent>
    </Card>
  );
}
