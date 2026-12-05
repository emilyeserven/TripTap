import type { GrammarPoint } from "@sentence-bank/types";

import { Link } from "@tanstack/react-router";

import { Markdown } from "@/components/Markdown";
import { Badge } from "@/components/ui/badge";

/**
 * Read-only view of a grammar point that has no grammar note behind it (kept from an AI lesson, or
 * created through the API). Deliberately plain next to `GrammarNoteView`: such a point has no
 * constructions, relations or resources, just its summary and examples.
 */
export function GrammarPointView({
  point,
}: { point: GrammarPoint }) {
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="text-2xl font-semibold">{point.title}</h2>
        {point.nuance ? <p className="text-muted-foreground">{point.nuance}</p> : null}
        <p className="flex flex-wrap items-center gap-2 pt-1">
          {point.origin === "ai_lesson" ? <Badge variant="secondary">From an AI lesson</Badge> : null}
          {point.tagName ? <Badge variant="outline">{point.tagName}</Badge> : null}
        </p>
      </div>

      {point.status === "merged" && point.mergedIntoId
        ? (
          <p className="text-sm">
            {"This point was merged into another. "}
            <Link
              to="/grammar/$id"
              params={{
                id: point.mergedIntoId,
              }}
              className="underline"
            >
              Open the point it was merged into
            </Link>
            .
          </p>
        )
        : null}
      {point.status === "new"
        ? (
          <p className="text-sm text-muted-foreground">
            {"Not condensed yet. "}
            <Link
              to="/grammar/condense"
              className="underline"
            >
              Review new grammar
            </Link>
            .
          </p>
        )
        : null}

      {point.summary ? <Markdown content={point.summary} /> : null}

      {point.examples.length > 0
        ? (
          <section className="space-y-2">
            <h3
              className="
                text-sm font-semibold tracking-wide text-muted-foreground
                uppercase
              "
            >
              Examples
            </h3>
            <ul className="space-y-2">
              {point.examples.map(e => (
                <li key={e.jp}>
                  <p lang="ja">{e.jp}</p>
                  <p className="text-sm text-muted-foreground">{e.en}</p>
                </li>
              ))}
            </ul>
          </section>
        )
        : null}
    </div>
  );
}
