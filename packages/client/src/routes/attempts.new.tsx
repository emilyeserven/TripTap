import { useState } from "react";

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateAnswerSheet } from "@/hooks/useAnswerSheets";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useQuestionSheets } from "@/hooks/useQuestionSheets";
import { generateAnswerSheetTitle } from "@/lib/answer-sheets";
import { todayCalendarDayIso } from "@/lib/due-date";

interface NewAnswerSheetSearch {
  questionSheetId?: string;
}

export const Route = createFileRoute("/attempts/new")({
  validateSearch: (search: Record<string, unknown>): NewAnswerSheetSearch => ({
    questionSheetId:
      typeof search.questionSheetId === "string" ? search.questionSheetId : undefined,
  }),
  component: NewAnswerSheetPage,
});

/**
 * Minimal create step: an answer sheet is created immediately (so it gets an id) once a question sheet
 * is chosen, then the learner is dropped into the autosaving editor to fill in answers and corrections.
 */
function NewAnswerSheetPage() {
  usePageTitle("New attempt");
  const navigate = useNavigate();
  const { questionSheetId: initial } = Route.useSearch();
  const sheets = useQuestionSheets();
  const create = useCreateAnswerSheet();

  const [questionSheetId, setQuestionSheetId] = useState(initial ?? "");
  const [title, setTitle] = useState("");

  const selected = (sheets.data ?? []).find(s => s.id === questionSheetId);

  const submit = async () => {
    if (!questionSheetId || create.isPending) return;
    // A brand-new sheet includes every part, so this is just "<sheet> — <date>" (parts are named only
    // once some are hidden, on the edit page).
    const derivedTitle =
      title.trim() || (selected ? generateAnswerSheetTitle(selected) : "Attempt");
    const saved = await create.mutateAsync({
      questionSheetId,
      // The learner's local calendar day (as UTC midnight) — not `new Date().toISOString()`, whose UTC
      // day is already tomorrow for an evening session west of UTC, mis-dating the attempt to "today".
      title: derivedTitle,
      date: todayCalendarDayIso(),
      entries: [],
    });
    navigate({
      to: "/attempts/$id/edit",
      params: {
        id: saved.id,
      },
    });
  };

  return (
    <section className="max-w-3xl space-y-6">
      <Button
        asChild
        variant="ghost"
        size="sm"
      >
        <Link
          to="/exercises"
          search={{
            tab: "answers",
          }}
        >
          <ArrowLeft className="size-4" />
          All attempts
        </Link>
      </Button>
      <div>
        <p className="text-sm text-muted-foreground">
          Pick an exercise to start — you’ll fill in your answers and corrections next, and it all
          saves automatically.
        </p>
      </div>
      <form
        className="space-y-4"
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="space-y-1.5">
          <Label>Exercise</Label>
          <Combobox
            value={questionSheetId}
            onChange={setQuestionSheetId}
            options={(sheets.data ?? []).map(s => ({
              value: s.id,
              label: s.title,
            }))}
            ariaLabel="Exercise"
            placeholder={sheets.isLoading ? "Loading…" : "Choose an exercise…"}
            className="w-full max-w-md"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="new-as-title">Title (optional)</Label>
          <Input
            id="new-as-title"
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder={
              selected ? generateAnswerSheetTitle(selected) : "Defaults to the sheet name + date"
            }
            className="max-w-md"
          />
        </div>
        <Button
          type="submit"
          disabled={!questionSheetId || create.isPending}
        >
          {create.isPending ? "Creating…" : "Create attempt"}
        </Button>
      </form>
    </section>
  );
}
