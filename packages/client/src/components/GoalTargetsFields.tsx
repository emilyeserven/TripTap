import type { BookmarkSectionRef, GoalResource } from "@sentence-bank/types";

import { Plus, Trash2 } from "lucide-react";

import { BookmarkSectionMultiSelect } from "@/components/BookmarkSectionMultiSelect";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";
import { MultiSelect } from "@/components/ui/multi-select";
import { useBookmarkRecord, useBookmarkRecords } from "@/hooks/useBookmarks";
import { useGrammarPoints } from "@/hooks/useGrammarPoints";

/**
 * The grammar points a goal covers: a searchable multi-select over the master grammar list. Retired
 * (merged/dropped) points aren't offered, but one already on the goal keeps its chip so it can be removed.
 */
export function GoalGrammarPointsField({
  goalId,
  value,
  onChange,
}: {
  goalId: string;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const points = useGrammarPoints();
  const options = (points.data ?? [])
    .filter(p => p.status === "settled" || p.status === "new" || value.includes(p.id))
    .map(p => ({
      value: p.id,
      label: p.title,
      ...(p.status === "settled"
        ? {}
        : {
            muted: true,
          }),
    }));
  const known = new Set(options.map(o => o.value));
  for (const id of value) {
    if (!known.has(id))
      options.push({
        value: id,
        label: points.isLoading ? "Loading…" : "Missing grammar point",
      });
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor={`goal-grammar-${goalId}`}>Grammar points</Label>
      <MultiSelect
        value={value}
        onChange={onChange}
        options={options}
        ariaLabel="Grammar points"
        placeholder={points.isLoading ? "Loading grammar points…" : "Select grammar points…"}
        searchPlaceholder="Search grammar points…"
        emptyText="No grammar points match."
      />
    </div>
  );
}

/** A section id as a picker reference; the picker labels it from the bookmark's tree. */
function sectionRef(id: string): BookmarkSectionRef {
  return {
    id,
    label: id,
    type: "page",
    startValue: null,
    endValue: null,
  };
}

/** One attached resource: which bookmark, and optionally which of its sections. */
function GoalResourceRow({
  value,
  options,
  onChange,
  onRemove,
}: {
  value: GoalResource;
  options: { value: string; label: string }[];
  onChange: (next: GoalResource) => void;
  onRemove: () => void;
}) {
  const record = useBookmarkRecord(value.resourceId || null);
  const tree = record.data?.sectionTree ?? [];
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex items-center gap-2">
        <Combobox
          value={value.resourceId}
          onChange={resourceId =>
            onChange({
              resourceId,
              sectionIds: [],
            })
          }
          options={options}
          className="w-full"
          ariaLabel="Resource"
          placeholder="Select a resource…"
        />
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label="Remove resource"
          onClick={onRemove}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
      {value.resourceId && tree.length > 0 && (
        <BookmarkSectionMultiSelect
          nodes={tree}
          value={value.sectionIds.map(sectionRef)}
          onChange={refs =>
            onChange({
              ...value,
              sectionIds: refs.map(r => r.id),
            })
          }
          ariaLabel="Sections"
        />
      )}
      {value.resourceId && (
        <p className="text-xs text-muted-foreground">
          {value.sectionIds.length === 0
            ? "The whole resource. Pick sections to narrow it."
            : `${value.sectionIds.length} section${value.sectionIds.length === 1 ? "" : "s"}.`}
        </p>
      )}
    </div>
  );
}

/** The bookmark resources a goal works through (Textbooks & Worksheets channel), each with sections. */
export function GoalResourcesField({
  value,
  onChange,
}: {
  value: GoalResource[];
  onChange: (resources: GoalResource[]) => void;
}) {
  const records = useBookmarkRecords("resource");
  const data = records.data ?? [];
  const options = [
    ...data.map(r => ({
      value: r.id,
      label: r.title,
    })),
    ...value
      .filter(r => r.resourceId && !data.some(d => d.id === r.resourceId))
      .map(r => ({
        value: r.resourceId,
        label: records.isLoading ? "Loading…" : r.resourceId,
      })),
  ];
  return (
    <div className="space-y-1.5">
      <Label>Resources</Label>
      {records.isError && (
        <p className="text-sm text-destructive">
          Couldn&apos;t reach the bookmarks app, so resources can&apos;t be picked right now.
        </p>
      )}
      {value.map((resource, index) => (
        <GoalResourceRow
          // Rows are positional: a resource can appear before its id is picked.

          key={index}
          value={resource}
          options={options}
          onChange={next => onChange(value.map((r, i) => (i === index ? next : r)))}
          onRemove={() => onChange(value.filter((_, i) => i !== index))}
        />
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() =>
          onChange([
            ...value,
            {
              resourceId: "",
              sectionIds: [],
            },
          ])
        }
      >
        <Plus className="size-4" />
        Add resource
      </Button>
    </div>
  );
}
