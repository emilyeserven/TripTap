import type { GrammarPoint } from "@sentence-bank/types";

import { Link } from "@tanstack/react-router";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

/**
 * List-item for a grammar point that has no grammar note behind it: one created through the API, or
 * one kept from an AI lesson by the condensing pass. Note-backed points keep using `GrammarNoteCard`.
 */
export function GrammarPointCard({
  point,
}: { point: GrammarPoint }) {
  return (
    <Card>
      <CardContent className="space-y-2 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <Link
            to="/grammar/$id"
            params={{
              id: point.id,
            }}
            className="
              text-lg font-semibold
              hover:underline
            "
          >
            {point.title}
          </Link>
          {point.nuance
            ? <span className="text-sm text-muted-foreground">{point.nuance}</span>
            : null}
        </div>
        <p
          className="
            flex flex-wrap items-center gap-2 text-xs text-muted-foreground
          "
        >
          {point.origin === "ai_lesson" ? <Badge variant="secondary">From an AI lesson</Badge> : null}
          {point.examples.length > 0
            ? `${point.examples.length} example${point.examples.length === 1 ? "" : "s"}`
            : null}
        </p>
        {point.summary
          ? <p className="line-clamp-2 text-sm text-muted-foreground">{point.summary}</p>
          : null}
      </CardContent>
    </Card>
  );
}
