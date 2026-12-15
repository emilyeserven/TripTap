import type { GoalResource, LessonHomeworkItem } from "@sentence-bank/types";

import { useMemo } from "react";

import { Plus, Trash2 } from "lucide-react";

import { GoalResourcesField } from "@/components/GoalTargetsFields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useBookmarkRecord } from "@/hooks/useBookmarks";
import { newId } from "@/lib/id";
import { buildSectionRef } from "@/lib/sections";

/** A blank homework item, ready to be filled in. */
function blankItem(): LessonHomeworkItem {
  return {
    id: newId(),
    title: "",
    notes: null,
    resources: [],
    done: false,
  };
}

/**
 * The homework editor for a lesson: any number of items, each with what to do, optional notes, a done
 * box, and the Library resources (and sections within them) it's assigned to. Items with a blank title
 * are dropped on save (`normalizeHomework`), so a half-added row never reaches the API.
 */
export function LessonHomeworkEditor({
  items,
  onChange,
}: {
  items: LessonHomeworkItem[];
  onChange: (items: LessonHomeworkItem[]) => void;
}) {
  const patch = (id: string, next: Partial<LessonHomeworkItem>) =>
    onChange(
      items.map(item =>
        item.id === id
          ? {
              ...item,
              ...next,
            }
          : item,
      ),
    );

  return (
    <div className="space-y-3">
      {items.length === 0 && <p className="text-sm text-muted-foreground">No homework yet.</p>}
      {items.map((item, index) => (
        <div
          key={item.id}
          className="space-y-3 rounded-md border p-3"
        >
          <div className="flex items-center gap-2">
            <Checkbox
              checked={item.done}
              onCheckedChange={checked =>
                patch(item.id, {
                  done: checked === true,
                })
              }
              aria-label="Done"
            />
            <Input
              value={item.title}
              onChange={e =>
                patch(item.id, {
                  title: e.target.value,
                })
              }
              aria-label={`Homework ${index + 1}`}
              placeholder="What to do, e.g. “Exercises 3 and 4”"
              className="flex-1"
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="Remove homework"
              onClick={() => onChange(items.filter(i => i.id !== item.id))}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`homework-notes-${item.id}`}>Notes (optional)</Label>
            <Textarea
              id={`homework-notes-${item.id}`}
              value={item.notes ?? ""}
              onChange={e =>
                patch(item.id, {
                  notes: e.target.value,
                })
              }
              rows={2}
              placeholder="Instructions, due date…"
            />
          </div>
          <GoalResourcesField
            value={item.resources}
            onChange={resources =>
              patch(item.id, {
                resources,
              })
            }
          />
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onChange([...items, blankItem()])}
      >
        <Plus className="size-4" />
        Add homework
      </Button>
    </div>
  );
}

/** One assigned resource, read-only: its title (linked when it has one) and its sections' breadcrumbs. */
function HomeworkResource({ value }: { value: GoalResource }) {
  const record = useBookmarkRecord(value.resourceId);
  const sectionLabels = useMemo(() => {
    const byId = new Map((record.data?.sectionTree ?? []).map(n => [n.id, n]));
    return value.sectionIds.map(id => ({
      id,
      label:
        buildSectionRef(byId, id)?.label ?? (record.isLoading ? "Loading…" : "Missing section"),
    }));
  }, [record.data, record.isLoading, value.sectionIds]);

  const title = record.data?.title ?? (record.isLoading ? "Loading…" : "Unknown resource");
  return (
    <li className="flex flex-wrap items-center gap-1.5 text-sm">
      {record.data?.url ? (
        <a
          href={record.data.url}
          target="_blank"
          rel="noreferrer"
          className="font-medium underline-offset-2 hover:underline"
        >
          {title}
        </a>
      ) : (
        <span className="font-medium">{title}</span>
      )}
      {sectionLabels.length === 0 ? (
        <span className="text-xs text-muted-foreground">(whole resource)</span>
      ) : (
        sectionLabels.map(s => (
          <Badge
            key={s.id}
            variant="outline"
          >
            {s.label}
          </Badge>
        ))
      )}
    </li>
  );
}

/**
 * The read-only homework list for the lesson view. The done box still works here, so homework can be
 * ticked off without opening the editor.
 */
export function LessonHomeworkList({
  items,
  onToggleDone,
}: {
  items: LessonHomeworkItem[];
  onToggleDone: (id: string, done: boolean) => void;
}) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">No homework.</p>;
  return (
    <ul className="space-y-2">
      {items.map(item => (
        <li
          key={item.id}
          className="space-y-2 rounded-md border p-3"
        >
          <div className="flex items-center gap-2">
            <Checkbox
              id={`homework-done-${item.id}`}
              checked={item.done}
              onCheckedChange={checked => onToggleDone(item.id, checked === true)}
            />
            <label
              htmlFor={`homework-done-${item.id}`}
              className={item.done ? "text-muted-foreground line-through" : "font-medium"}
            >
              {item.title}
            </label>
          </div>
          {item.notes ? (
            <p className="text-sm whitespace-pre-wrap text-muted-foreground">{item.notes}</p>
          ) : null}
          {item.resources.length > 0 ? (
            <ul className="space-y-1">
              {item.resources.map(r => (
                <HomeworkResource
                  key={r.resourceId}
                  value={r}
                />
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
