import type { Lesson, LessonImportInput, LessonImportPlan } from "@sentence-bank/types";

import { useState } from "react";

import { parseLessonImport, planLessonImport } from "@sentence-bank/types";
import { Link } from "@tanstack/react-router";
import { Check, Copy, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { LessonImportReviewDialog } from "@/components/LessonImportReviewDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { useGrammarPoints } from "@/hooks/useGrammarPoints";
import { useHermesComplete, useImportLessonNotes } from "@/hooks/useLessons";
import { useSentencesForLesson } from "@/hooks/useSentences";
import { useHermesSettings } from "@/hooks/useSettings";
import { useTutors } from "@/hooks/useTutors";
import { buildLessonImportPrompt, lessonHasNotes } from "@/lib/lesson-import";

/** "3 words, 2 sentences" — the parts of an import result that wrote something. */
function summarize(parts: [number, string][]): string {
  return parts
    .filter(([n]) => n > 0)
    .map(([n, label]) => `${n} ${label}${n === 1 ? "" : "s"}`)
    .join(", ");
}

/**
 * Turn a lesson's raw notes into study items. Copy a prompt (the notes appended as JSON) into any LLM,
 * or run it through the learner's Hermes gateway when one is set up in Settings; either way the answer
 * is parsed against the shared contract and every proposed item is shown in a confirm dialog before
 * anything is written.
 */
export function LessonNotesImport({ lesson }: { lesson: Lesson }) {
  const tutors = useTutors();
  const sentences = useSentencesForLesson(lesson.id);
  const grammarPoints = useGrammarPoints();
  const hermes = useHermesSettings();
  const runHermes = useHermesComplete();
  const importNotes = useImportLessonNotes();

  const [answer, setAnswer] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const { copied, copy } = useCopyToClipboard({
    resetAfterMs: 1500,
  });
  const [plan, setPlan] = useState<LessonImportPlan | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);

  const hasNotes = lessonHasNotes(lesson);
  const tutorName = (tutors.data ?? []).find(t => t.id === lesson.tutorId)?.name ?? null;
  const prompt = () => buildLessonImportPrompt(lesson, tutorName);
  const hermesReady = hermes.data?.configured ?? false;

  async function copyPrompt() {
    // The shared hook falls back to execCommand: on plain HTTP (the app on a Tailnet) the browser
    // doesn't expose navigator.clipboard at all, which is what made this button always fail.
    if (!(await copy(prompt()))) {
      toast.error("Couldn't copy the prompt", {
        description:
          "Your browser blocked clipboard access. Try again, or select the prompt text by hand.",
      });
    }
  }

  /** Parse an answer and open the review, or show why it can't be read. */
  function review(text: string) {
    setErrors([]);
    const parsed = parseLessonImport(text);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setApplyError(null);
    setPlan(
      planLessonImport(parsed.data, {
        title: lesson.title,
        wordNotes: lesson.wordNotes ?? [],
        homeworkTitles: (lesson.homework ?? []).map(h => h.title),
        sentenceTexts: (sentences.data ?? []).map(s => s.text),
        grammarPoints: grammarPoints.data ?? [],
      }),
    );
  }

  async function runWithHermes() {
    setErrors([]);
    try {
      const result = await runHermes.mutateAsync(prompt());
      setAnswer(result.content);
      review(result.content);
    } catch (err) {
      setErrors([(err as Error).message]);
    }
  }

  async function apply(input: LessonImportInput) {
    setApplyError(null);
    try {
      const result = await importNotes.mutateAsync({
        id: lesson.id,
        input,
      });
      const added = summarize([
        [result.wordNotesAdded, "word"],
        [result.homeworkAdded, "homework item"],
        [result.sentenceIds.length, "sentence"],
        [result.grammarPointIds.length, "grammar point"],
      ]);
      const skipped =
        result.wordNotesSkipped.length +
        result.homeworkSkipped.length +
        result.sentencesSkipped.length +
        result.grammarSkipped.length;
      toast.success(added ? `Added ${added}` : "Nothing new to add", {
        description:
          [
            result.titleSet ? "Title set." : "",
            result.vocabQueued > 0 ? `${result.vocabQueued} queued for Renshuu.` : "",
            skipped > 0 ? `${skipped} already existed and were skipped.` : "",
          ]
            .filter(Boolean)
            .join(" ") || undefined,
      });
      setPlan(null);
      setAnswer("");
    } catch (err) {
      setApplyError((err as Error).message);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4" />
          Convert notes to study items
        </CardTitle>
        <CardDescription>
          Copy the prompt into an LLM, paste its answer below, and review what it found (words,
          homework, sentences, grammar) before anything is added.
          {hermesReady ? " Or run it straight through your Hermes gateway." : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!hasNotes ? (
          <p className="text-sm text-muted-foreground">
            This lesson has no notes or listening notes yet. Add some on the edit page first.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void copyPrompt()}
              >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? "Copied" : "Copy prompt"}
              </Button>
              {hermesReady ? (
                <Button
                  type="button"
                  onClick={() => void runWithHermes()}
                  disabled={runHermes.isPending}
                >
                  {runHermes.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Sparkles className="size-4" />
                  )}
                  {runHermes.isPending ? "Hermes is reading…" : "Run with Hermes"}
                </Button>
              ) : null}
            </div>
            {!hermesReady && !hermes.isLoading ? (
              <p className="text-xs text-muted-foreground">
                Want one click instead of copy and paste? Add your Hermes gateway in{" "}
                <Link
                  to="/settings"
                  className="underline underline-offset-2"
                >
                  Settings
                </Link>
                .
              </p>
            ) : null}
            <Textarea
              value={answer}
              onChange={event => setAnswer(event.target.value)}
              placeholder={
                'Paste the LLM\'s answer here: { "words": [ … ], "sentences": [ … ], "grammar": [ … ] }'
              }
              rows={6}
              className="font-mono text-xs"
              aria-label="LLM answer"
            />
            {errors.length > 0 ? (
              <ul className="space-y-1 text-sm text-destructive">
                {errors.map(error => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            ) : null}
            <Button
              type="button"
              onClick={() => review(answer)}
              disabled={!answer.trim()}
            >
              Review
            </Button>
          </>
        )}
      </CardContent>
      {plan ? (
        <LessonImportReviewDialog
          plan={plan}
          open
          onOpenChange={open => {
            if (!open) setPlan(null);
          }}
          onApply={apply}
          applying={importNotes.isPending}
          error={applyError}
        />
      ) : null}
    </Card>
  );
}
