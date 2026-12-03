import type { DrillMistakeReasonRef, Sentence, SentenceTermRef } from "@sentence-bank/types";

import { useState } from "react";

import { termCategory } from "../lib/terms";

import { DrillReasonPicker } from "@/components/DrillReasonPicker";
import { ExplanationSyntaxHint } from "@/components/ExplanationSyntaxHint";
import { TermPicker } from "@/components/TermPicker";
import { ThemePicker } from "@/components/ThemePicker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCreateSentence, useUpdateSentence } from "@/hooks/useSentences";

/**
 * Create/edit form for a My Sentence — independent of the practice worksheet. Collects the written
 * sentence plus the intended/actual meaning, an optional correction and explanation, a needs-correction
 * flag, and grammar/vocab/general tags. Passing `mySentence` puts it in edit mode (seeds the fields and
 * saves via update); otherwise it creates a new one.
 */
export function MySentenceForm({
  mySentence,
  onSuccess,
  lessonId,
  defaultLanguage,
  prefill,
  embedded = false,
}: {
  mySentence?: Sentence;
  onSuccess?: (id: string) => void;
  /** When creating from a lesson, links the new sentence to it. */
  lessonId?: string;
  /** Seeds the language field for a fresh sentence (e.g. the lesson's language). */
  defaultLanguage?: string;
  /**
   * Seed fields for a *new* sentence (create mode only; ignored when editing). Used to pre-populate the
   * form from a drill mistake — its text/correction/explanation and its tagged reasons.
   */
  prefill?: {
    text?: string;
    translation?: string | null;
    correction?: string | null;
    explanation?: string | null;
    reasons?: DrillMistakeReasonRef[] | null;
    needsCorrection?: boolean;
  };
  /**
   * Render without a `<form>` element (a plain `<div>`, submitting on button click). Use when nesting
   * inside another form — e.g. the lesson editor — since nested forms cause the outer form to submit
   * and the page to reload before the sentence saves.
   */
  embedded?: boolean;
}) {
  const create = useCreateSentence();
  const update = useUpdateSentence();
  const editing = mySentence !== undefined;

  const [text, setText] = useState(mySentence?.text ?? prefill?.text ?? "");
  const [translation, setTranslation] = useState(mySentence?.translation ?? prefill?.translation ?? "");
  const [correction, setCorrection] = useState(mySentence?.correction ?? prefill?.correction ?? "");
  const [actualMeaning, setActualMeaning] = useState(mySentence?.actualMeaning ?? "");
  const [explanation, setExplanation] = useState(mySentence?.explanation ?? prefill?.explanation ?? "");
  const [language, setLanguage] = useState(
    mySentence?.language ?? defaultLanguage ?? "Japanese",
  );
  const [needsCorrection, setNeedsCorrection] = useState(
    mySentence?.needsCorrection ?? prefill?.needsCorrection ?? true,
  );
  const [reasons, setReasons] = useState<DrillMistakeReasonRef[]>(
    mySentence?.reasons ?? prefill?.reasons ?? [],
  );

  const initialTerms = mySentence?.terms ?? [];
  const [vocabTerms, setVocabTerms] = useState<SentenceTermRef[]>(
    initialTerms.filter(t => termCategory(t) === "vocabulary"),
  );
  const [grammarTerms, setGrammarTerms] = useState<SentenceTermRef[]>(
    initialTerms.filter(t => termCategory(t) === "grammar"),
  );
  const [generalTerms, setGeneralTerms] = useState<SentenceTermRef[]>(
    initialTerms.filter(t => termCategory(t) === "general"),
  );
  const [resourceTerms, setResourceTerms] = useState<SentenceTermRef[]>(
    initialTerms.filter(t => termCategory(t) === "resource"),
  );
  // Grammar-source tags this sentence used *incorrectly* — kept separate from the neutral grammar tags.
  const [incorrectGrammarTerms, setIncorrectGrammarTerms] = useState<SentenceTermRef[]>(
    mySentence?.incorrectGrammarTerms ?? [],
  );
  const [themeIds, setThemeIds] = useState<string[]>(mySentence?.themeIds ?? []);

  const pending = create.isPending || update.isPending;
  const canSubmit = text.trim().length > 0 && language.trim().length > 0 && !pending;

  const submit = async () => {
    if (!canSubmit) return;
    const terms = [...vocabTerms, ...grammarTerms, ...generalTerms, ...resourceTerms];
    const input = {
      kind: "mine" as const,
      text: text.trim(),
      language: language.trim(),
      translation: translation.trim() || null,
      correction: correction.trim() || null,
      needsCorrection,
      actualMeaning: actualMeaning.trim() || null,
      explanation: explanation.trim() || null,
      terms: terms.length > 0 ? terms : null,
      themeIds: themeIds.length > 0 ? themeIds : null,
      incorrectGrammarTerms: incorrectGrammarTerms.length > 0 ? incorrectGrammarTerms : null,
      lessonId: mySentence?.lessonId ?? lessonId ?? null,
      reasons: reasons.length > 0 ? reasons : null,
    };
    const saved = editing
      ? await update.mutateAsync({
        id: mySentence.id,
        input,
      })
      : await create.mutateAsync(input);
    onSuccess?.(saved.id);
  };

  const content = (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="ms-text">Sentence you wrote</Label>
        <Textarea
          id="ms-text"
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="家賃も上がるし、まだローンもあるから、頭が痛いんだよね。"
          rows={2}
          className="text-lg"
        />
      </div>

      <div
        className="
          grid gap-4
          sm:grid-cols-2
        "
      >
        <div className="space-y-1.5">
          <Label htmlFor="ms-translation">Intended meaning</Label>
          <Textarea
            id="ms-translation"
            value={translation}
            onChange={e => setTranslation(e.target.value)}
            placeholder="What you meant to say"
            rows={2}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ms-actual">What it actually says</Label>
          <Textarea
            id="ms-actual"
            value={actualMeaning}
            onChange={e => setActualMeaning(e.target.value)}
            placeholder="The literal reading of what you wrote, if different"
            rows={2}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="ms-correction">Correction</Label>
        <Textarea
          id="ms-correction"
          value={correction}
          onChange={e => setCorrection(e.target.value)}
          placeholder="The corrected sentence (leave blank to correct it later)"
          rows={2}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="ms-explanation">Explanation</Label>
        <Textarea
          id="ms-explanation"
          value={explanation}
          onChange={e => setExplanation(e.target.value)}
          placeholder="Why it was wrong — e.g. a note from your tutor"
          rows={2}
        />
        <ExplanationSyntaxHint
          explanation={explanation}
          target={correction.trim() || text}
        />
      </div>

      <div className="space-y-1.5">
        <Label>Reasons</Label>
        <p className="text-xs text-muted-foreground">
          Categorize why it was wrong, using the same reasons as your drill sessions.
        </p>
        <DrillReasonPicker
          value={reasons}
          onChange={setReasons}
        />
      </div>

      <div
        className="flex flex-wrap items-end gap-6"
      >
        <div
          className="
            space-y-1.5
            sm:max-w-xs
          "
        >
          <Label htmlFor="ms-language">Language</Label>
          <Input
            id="ms-language"
            value={language}
            onChange={e => setLanguage(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <Checkbox
            checked={needsCorrection}
            onCheckedChange={v => setNeedsCorrection(v === true)}
          />
          Still needs correction
        </label>
      </div>

      <div
        className="
          grid gap-4
          sm:grid-cols-2
        "
      >
        <TermPicker
          category="vocabulary"
          label="Vocabulary tags"
          value={vocabTerms}
          onChange={setVocabTerms}
        />
        <TermPicker
          category="grammar"
          label="Grammar tags"
          value={grammarTerms}
          onChange={setGrammarTerms}
        />
        <TermPicker
          category="grammar"
          label="Grammar used incorrectly"
          value={incorrectGrammarTerms}
          onChange={setIncorrectGrammarTerms}
        />
        <TermPicker
          category="general"
          label="General tags"
          value={generalTerms}
          onChange={setGeneralTerms}
        />
        <TermPicker
          category="resource"
          label="Resources"
          value={resourceTerms}
          onChange={setResourceTerms}
        />
      </div>

      <div className="space-y-1.5">
        <Label>Themes</Label>
        <ThemePicker
          value={themeIds}
          onChange={setThemeIds}
        />
      </div>

      <div className="flex items-center gap-2">
        <Button
          type={embedded ? "button" : "submit"}
          disabled={!canSubmit}
          onClick={embedded ? () => void submit() : undefined}
        >
          {pending
            ? "Saving…"
            : editing
              ? "Save changes"
              : "Add sentence"}
        </Button>
      </div>
    </>
  );

  if (embedded) {
    return <div className="space-y-4">{content}</div>;
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {content}
    </form>
  );
}
