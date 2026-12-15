import type { LessonImportSelection } from "@/lib/lesson-import";
import type { LessonImportPlan } from "@sentence-bank/types";

import type { ReactNode } from "react";
import { useState } from "react";

import { Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { initialSelection, selectionCount, selectionToInput } from "@/lib/lesson-import";

type ListKey = "words" | "queue" | "homework" | "sentences" | "grammar";

/** One reviewable row: a checkbox, the item, and why it's unchecked when it's a duplicate. */
function Row({
  checked,
  onToggle,
  duplicate,
  children,
}: {
  checked: boolean;
  onToggle: () => void;
  duplicate: string | null;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 rounded-md border p-3 text-sm">
      <Checkbox
        checked={checked}
        onCheckedChange={onToggle}
        className="mt-0.5"
        aria-label="Keep this item"
      />
      <div className="min-w-0 flex-1 space-y-1">
        {children}
        {duplicate ? (
          <p className="text-xs text-muted-foreground">Skipped by default: {duplicate}.</p>
        ) : null}
      </div>
    </li>
  );
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">
        {title} <span className="font-normal text-muted-foreground">({count})</span>
      </h3>
      <ul className="space-y-2">{children}</ul>
    </section>
  );
}

/**
 * The confirm step of the tutor-lesson notes import: every item the LLM proposed, with a checkbox.
 * Items that already exist start unchecked (with the reason), so applying the defaults never writes a
 * duplicate. Nothing is written until Apply.
 */
export function LessonImportReviewDialog({
  plan,
  open,
  onOpenChange,
  onApply,
  applying,
  error,
}: {
  plan: LessonImportPlan;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApply: (input: ReturnType<typeof selectionToInput>) => Promise<unknown>;
  applying: boolean;
  error: string | null;
}) {
  const [selection, setSelection] = useState<LessonImportSelection>(() => initialSelection(plan));

  const toggle = (key: ListKey, index: number) =>
    setSelection(prev => {
      const next = new Set(prev[key]);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return {
        ...prev,
        [key]: next,
      };
    });

  const count = selectionCount(selection);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Review what to add</DialogTitle>
          <DialogDescription>
            Untick anything you don&apos;t want. Words go to this lesson&apos;s flagged words,
            homework to its Homework (assign books and sections on the edit page), sentences to its
            My Sentences, and grammar points to the grammar list as new points for the next
            condensing review.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {plan.title ? (
            <Group
              title="Lesson title"
              count={1}
            >
              <Row
                checked={selection.title}
                onToggle={() =>
                  setSelection(prev => ({
                    ...prev,
                    title: !prev.title,
                  }))
                }
                duplicate={null}
              >
                <p className="font-medium">{plan.title}</p>
              </Row>
            </Group>
          ) : null}

          <Group
            title="Flagged words"
            count={plan.words.length}
          >
            {plan.words.map(({ item, duplicate }, i) => (
              <Row
                key={`w-${i}`}
                checked={selection.words.has(i)}
                onToggle={() => toggle("words", i)}
                duplicate={duplicate}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-medium">{item.word}</span>
                  {item.reading ? (
                    <span className="text-muted-foreground">{item.reading}</span>
                  ) : null}
                  <Badge variant="outline">
                    {item.status === "shaky" ? "Shaky" : "Didn't know"}
                  </Badge>
                </div>
                {item.meaning ? <p>{item.meaning}</p> : null}
                {item.notes ? (
                  <p className="whitespace-pre-wrap text-muted-foreground">{item.notes}</p>
                ) : null}
                <label className="flex w-fit cursor-pointer items-center gap-2 text-xs">
                  <Checkbox
                    checked={selection.queue.has(i)}
                    onCheckedChange={() => toggle("queue", i)}
                    disabled={!selection.words.has(i)}
                  />
                  Also queue for Renshuu
                </label>
              </Row>
            ))}
          </Group>

          <Group
            title="Homework"
            count={plan.homework.length}
          >
            {plan.homework.map(({ item, duplicate }, i) => (
              <Row
                key={`h-${i}`}
                checked={selection.homework.has(i)}
                onToggle={() => toggle("homework", i)}
                duplicate={duplicate}
              >
                <p className="font-medium">{item.title}</p>
                {item.notes ? (
                  <p className="whitespace-pre-wrap text-muted-foreground">{item.notes}</p>
                ) : null}
              </Row>
            ))}
          </Group>

          <Group
            title="My Sentences"
            count={plan.sentences.length}
          >
            {plan.sentences.map(({ item, duplicate }, i) => (
              <Row
                key={`s-${i}`}
                checked={selection.sentences.has(i)}
                onToggle={() => toggle("sentences", i)}
                duplicate={duplicate}
              >
                {/* Show the final sentence (the tutor's fix when there is one), never the mistake beside it. */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-medium">{item.correction ?? item.text}</span>
                  {item.correction ? <Badge variant="secondary">Corrected</Badge> : null}
                </div>
                {item.translation ? <p>{item.translation}</p> : null}
                {item.explanation ? (
                  <p className="text-muted-foreground">{item.explanation}</p>
                ) : null}
              </Row>
            ))}
          </Group>

          <Group
            title="Grammar points"
            count={plan.grammar.length}
          >
            {plan.grammar.map(({ item, duplicate }, i) => (
              <Row
                key={`g-${i}`}
                checked={selection.grammar.has(i)}
                onToggle={() => toggle("grammar", i)}
                duplicate={duplicate}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-medium">{item.title}</span>
                  {item.nuance ? <Badge variant="outline">{item.nuance}</Badge> : null}
                </div>
                {item.summary ? <p>{item.summary}</p> : null}
                {(item.examples ?? []).map(ex => (
                  <p
                    key={ex.jp}
                    className="text-muted-foreground"
                  >
                    {ex.jp} · {ex.en}
                  </p>
                ))}
              </Row>
            ))}
          </Group>
        </div>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={applying}
          >
            Cancel
          </Button>
          <Button
            onClick={() => void onApply(selectionToInput(plan, selection))}
            disabled={count === 0 || applying}
          >
            {applying ? <Loader2 className="size-4 animate-spin" /> : null}
            Add {count} {count === 1 ? "item" : "items"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
