import type { StudyApiLogEntry } from "@sentence-bank/types";

import { useMemo, useState } from "react";

import { createFileRoute } from "@tanstack/react-router";
import { CopyIcon, RefreshCwIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useStudyLog } from "@/hooks/useStudy";

export const Route = createFileRoute("/study-log")({
  component: StudyLogPage,
});

/** Quick endpoint filters (path prefixes). */
const ENDPOINT_FILTERS = [
  {
    label: "All",
    path: "",
  },
  {
    label: "Daily options",
    path: "/api/study/daily-options",
  },
  {
    label: "Answers",
    path: "/api/study/daily-question",
  },
  {
    label: "Bookmarks write-back",
    path: "/api/bookmarks/",
  },
] as const;

/** Local-midnight bounds of a YYYY-MM-DD day, as ISO strings. */
function dayBounds(day: string): { since: string;
  until: Date; } {
  const start = new Date(`${day}T00:00:00`);
  return {
    since: start.toISOString(),
    until: new Date(start.getTime() + 86_400_000),
  };
}

function JsonBlock({
  label, value,
}: { label: string;
  value: unknown; }) {
  const text = value === null || value === undefined ? "" : JSON.stringify(value, null, 2);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {text && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void navigator.clipboard.writeText(text)}
            aria-label={`Copy ${label.toLowerCase()}`}
          >
            <CopyIcon className="size-3.5" />
            Copy
          </Button>
        )}
      </div>
      {text
        ? (
          <pre
            className="max-h-96 overflow-auto rounded-md bg-muted p-3 text-xs"
          >{text}
          </pre>
        )
        : <p className="text-xs text-muted-foreground">(empty)</p>}
    </div>
  );
}

function LogRow({
  entry,
}: { entry: StudyApiLogEntry }) {
  const ok = entry.statusCode < 400;
  return (
    <details className="rounded-md border">
      <summary
        className="
          flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm
        "
      >
        <span className="text-muted-foreground tabular-nums">
          {new Date(entry.createdAt).toLocaleString()}
        </span>
        <Badge variant="outline">{entry.method}</Badge>
        <span className="font-mono break-all">
          {entry.path}
          {entry.query ? `?${entry.query}` : ""}
        </span>
        <Badge variant={ok ? "secondary" : "destructive"}>{entry.statusCode}</Badge>
        <span className="text-xs text-muted-foreground tabular-nums">
          {entry.durationMs}
          {" "}
          ms
        </span>
      </summary>
      <div className="space-y-3 border-t p-3">
        <JsonBlock
          label="Request"
          value={entry.requestBody}
        />
        <JsonBlock
          label="Response"
          value={entry.responseBody}
        />
      </div>
    </details>
  );
}

/**
 * The LLM log: every call made to the study API (and the bookmark write-back proxy), newest first,
 * with the full request and response. Like the browser's Network tab, but kept on the server for 30
 * days and scoped to the LLM's traffic.
 */
function StudyLogPage() {
  usePageTitle("LLM log");
  const [path, setPath] = useState("");
  const [day, setDay] = useState("");
  const bounds = day ? dayBounds(day) : null;
  const log = useStudyLog({
    path: path || undefined,
    since: bounds?.since,
  });
  const until = bounds?.until.getTime() ?? null;
  const entries = useMemo(
    () => (log.data ?? []).filter(e => until === null || new Date(e.createdAt).getTime() < until),
    [log.data, until],
  );

  return (
    <section className="max-w-4xl space-y-4">
      <p className="text-sm text-muted-foreground">
        What the LLM was sent and what it sent back, for every call to the study API. Times are in
        your time zone; entries are kept for 30 days.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-2">
          {ENDPOINT_FILTERS.map(filter => (
            <Button
              key={filter.label}
              type="button"
              size="sm"
              variant={path === filter.path ? "default" : "outline"}
              onClick={() => setPath(filter.path)}
            >
              {filter.label}
            </Button>
          ))}
        </div>
        <div className="space-y-1">
          <Label htmlFor="study-log-day">Day</Label>
          <Input
            id="study-log-day"
            type="date"
            value={day}
            onChange={event => setDay(event.target.value)}
            className="w-44"
          />
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void log.refetch()}
        >
          <RefreshCwIcon className="size-4" />
          Refresh
        </Button>
      </div>
      {log.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {log.error && <p className="text-sm text-destructive">{log.error.message}</p>}
      {!log.isLoading && entries.length === 0 && (
        <p className="text-sm text-muted-foreground">No calls logged yet.</p>
      )}
      <div className="space-y-2">
        {entries.map(entry => (
          <LogRow
            key={entry.id}
            entry={entry}
          />
        ))}
      </div>
    </section>
  );
}
