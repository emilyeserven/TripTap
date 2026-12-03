import type { ReviewAction, ReviewRow } from "@/lib/grammar-condense";
import type { ApplyCondenseResult, GrammarCondenseExport } from "@sentence-bank/types";

import { useMemo, useRef, useState } from "react";

import { AlertTriangle, ArrowRight, Check, Copy } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { useApplyCondense } from "@/hooks/useGrammarPoints";
import {
  buildCondensePrompt,
  buildReviewRows,
  decisionsToApply,
  parseCondenseResult,
} from "@/lib/grammar-condense";

const ACTION_LABELS: Record<ReviewAction, string> = {
  merge: "Merge",
  keep: "Keep as its own point",
  drop: "Drop",
  skip: "Skip for now",
};

/** One line of `label: value`, omitted when there is no value. */
function Field({
  label, value,
}: { label: string;
  value: string | null | undefined; }) {
  if (!value) return null;
  return (
    <p className="text-sm">
      <span className="text-muted-foreground">{`${label}: `}</span>
      {value}
    </p>
  );
}

/** What the chosen action will do to this point, in words — including the LLM's proposed rewrite. */
function Outcome({
  row, action,
}: { row: ReviewRow;
  action: ReviewAction; }) {
  if (action === "merge" && row.target) {
    return (
      <div className="space-y-1 rounded-md border bg-muted/40 p-3">
        <p className="flex items-center gap-1 text-sm font-medium">
          <ArrowRight className="size-4" />
          {`Merges into ${row.target.title}`}
        </p>
        <Field
          label="Its nuance"
          value={row.target.nuance}
        />
        <Field
          label="Its summary"
          value={row.target.summary}
        />
        <p className="text-xs text-muted-foreground">
          Its text is left as it is. Only examples it doesn&apos;t already have are added.
        </p>
      </div>
    );
  }
  if (action === "keep") {
    const d = row.decision?.action === "keep" ? row.decision : null;
    const rewrites = d && (d.title !== undefined || d.nuance !== undefined || d.summary !== undefined);
    return (
      <div className="space-y-1 rounded-md border bg-muted/40 p-3">
        <p className="text-sm font-medium">Becomes a settled grammar point</p>
        {rewrites
          ? (
            <>
              <Field
                label="New title"
                value={d.title}
              />
              <Field
                label="New nuance"
                value={d.nuance}
              />
              <Field
                label="New summary"
                value={d.summary}
              />
            </>
          )
          : <p className="text-xs text-muted-foreground">Its text is kept as it is.</p>}
      </div>
    );
  }
  if (action === "drop") {
    return (
      <p className="rounded-md border bg-muted/40 p-3 text-sm">
        Hidden from your grammar. Its AI lesson still shows it.
      </p>
    );
  }
  return (
    <p
      className="
        rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground
      "
    >
      Left as new. It will be in the next export.
    </p>
  );
}

/** One new grammar point: what it says, what the LLM proposed, and the action picker. */
function ReviewRowCard({
  row, action, onAction,
}: { row: ReviewRow;
  action: ReviewAction;
  onAction: (action: ReviewAction) => void; }) {
  // Merge is only offered when the LLM named a usable target — there is no target picker here.
  const canMerge = row.decision?.action === "merge" && row.target !== null && !row.problem;
  const options: ReviewAction[] = canMerge ? ["merge", "keep", "drop", "skip"] : ["keep", "drop", "skip"];

  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-lg">{row.point.title}</CardTitle>
            {row.point.aiLessonTitle
              ? <CardDescription>{`From the AI lesson “${row.point.aiLessonTitle}”`}</CardDescription>
              : null}
          </div>
          <Select
            value={action}
            onValueChange={v => onAction(v as ReviewAction)}
          >
            <SelectTrigger
              className="w-56"
              aria-label={`Action for ${row.point.title}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map(o => (
                <SelectItem
                  key={o}
                  value={o}
                >
                  {ACTION_LABELS[o]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1">
          <Field
            label="Nuance"
            value={row.point.nuance}
          />
          <Field
            label="Summary"
            value={row.point.summary}
          />
          {row.point.examples.length > 0
            ? (
              <ul className="list-disc space-y-0.5 pl-5 text-sm">
                {row.point.examples.map(e => (
                  <li key={e.jp}>
                    <span lang="ja">{e.jp}</span>
                    <span className="text-muted-foreground">{` ${e.en}`}</span>
                  </li>
                ))}
              </ul>
            )
            : null}
        </div>

        {row.problem
          ? (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {`${row.problem}. Choose an action yourself or skip it.`}
            </p>
          )
          : null}
        {row.decision?.reason
          ? (
            <p className="text-sm">
              <Badge
                variant="secondary"
                className="mr-2"
              >
                {`LLM suggests: ${row.decision.action}`}
              </Badge>
              {row.decision.reason}
            </p>
          )
          : null}

        <Outcome
          row={row}
          action={action}
        />
      </CardContent>
    </Card>
  );
}

/**
 * The condensing pass, end to end: copy the prompt + data, paste the LLM's answer, review every
 * proposed decision, and apply only the ones left switched on. Nothing is written until Apply.
 */
export function GrammarCondenseReview({
  data,
}: { data: GrammarCondenseExport }) {
  const promptText = useMemo(() => buildCondensePrompt(data), [data]);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const {
    copied, copy,
  } = useCopyToClipboard({
    resetAfterMs: 2000,
  });

  const [answer, setAnswer] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [review, setReview] = useState<ReturnType<typeof buildReviewRows> | null>(null);
  const [actions, setActions] = useState<Record<string, ReviewAction>>({});
  const [result, setResult] = useState<ApplyCondenseResult | null>(null);
  const apply = useApplyCondense();

  function startReview() {
    setResult(null);
    const parsed = parseCondenseResult(answer);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      setReview(null);
      return;
    }
    setErrors([]);
    setActions({});
    setReview(buildReviewRows(data, parsed.decisions));
  }

  const toApply = review ? decisionsToApply(review.rows, actions) : [];

  async function submit() {
    try {
      const applied = await apply.mutateAsync(toApply);
      setResult(applied);
      setReview(null);
      setAnswer("");
      toast.success(`Applied ${applied.merged + applied.kept + applied.dropped} decisions`);
    }
    catch (err) {
      toast.error((err as Error).message);
    }
  }

  if (data.new.length === 0) {
    return (
      <div className="space-y-4">
        {result ? <ResultSummary result={result} /> : null}
        <p className="text-muted-foreground">
          Nothing to condense. Every grammar point is settled, merged or dropped.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {result ? <ResultSummary result={result} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>1. Copy the prompt</CardTitle>
          <CardDescription>
            {`${data.new.length} new grammar ${data.new.length === 1 ? "point" : "points"} from AI lessons,
            checked against ${data.settled.length} settled. Paste this into any LLM.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea
            ref={promptRef}
            readOnly
            value={promptText}
            rows={6}
            className="max-h-48 font-mono text-xs"
            aria-label="Condensing prompt and data"
          />
          <Button
            variant="outline"
            onClick={() => void copy(promptText, promptRef.current)}
          >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copied ? "Copied" : "Copy prompt and data"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Paste the answer</CardTitle>
          <CardDescription>
            Nothing changes yet. You review every decision before it is applied.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea
            value={answer}
            onChange={e => setAnswer(e.target.value)}
            rows={6}
            placeholder={"{ \"decisions\": [ … ] }"}
            className="max-h-48 font-mono text-xs"
            aria-label="LLM answer"
          />
          {errors.length > 0
            ? (
              <ul
                className="list-disc space-y-0.5 pl-5 text-sm text-destructive"
              >
                {errors.map(e => <li key={e}>{e}</li>)}
              </ul>
            )
            : null}
          <Button
            onClick={startReview}
            disabled={answer.trim().length === 0}
          >
            Review decisions
          </Button>
        </CardContent>
      </Card>

      {review
        ? (
          <section className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold">3. Review and apply</h2>
              {review.strays.length > 0
                ? (
                  <p className="text-sm text-muted-foreground">
                    {`${review.strays.length} ${review.strays.length === 1 ? "decision was" : "decisions were"}
                    ignored because the id is not one of your new points.`}
                  </p>
                )
                : null}
            </div>
            {review.rows.map(row => (
              <ReviewRowCard
                key={row.point.id}
                row={row}
                action={actions[row.point.id] ?? row.initialAction}
                onAction={action => setActions(a => ({
                  ...a,
                  [row.point.id]: action,
                }))}
              />
            ))}
            <div className="sticky bottom-4 flex justify-end">
              <Button
                size="lg"
                onClick={() => void submit()}
                disabled={toApply.length === 0 || apply.isPending}
              >
                {apply.isPending
                  ? "Applying…"
                  : `Apply ${toApply.length} of ${review.rows.length}`}
              </Button>
            </div>
          </section>
        )
        : null}
    </div>
  );
}

/** What the last Apply did, including anything the server refused. */
function ResultSummary({
  result,
}: { result: ApplyCondenseResult }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Applied</CardTitle>
        <CardDescription>
          {`${result.merged} merged, ${result.kept} kept, ${result.dropped} dropped.`}
        </CardDescription>
      </CardHeader>
      {result.skipped.length > 0
        ? (
          <CardContent>
            <ul className="list-disc space-y-0.5 pl-5 text-sm text-destructive">
              {result.skipped.map(s => <li key={`${s.id}:${s.message}`}>{s.message}</li>)}
            </ul>
          </CardContent>
        )
        : null}
    </Card>
  );
}
