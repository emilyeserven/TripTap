import type { CreateSentenceInput, RenshuuExampleSentence } from "@sentence-bank/types";

import { SentenceImportDialog } from "@/components/SentenceImportDialog";
import { useRenshuuExamples } from "@/hooks/useRenshuu";

/**
 * Build a create input from a Renshuu result. The text is already normalized toward the common
 * written form server-side; the `renshuu` tag plus a source note keep imported rows identifiable
 * whatever kind the learner picks.
 */
function toInput(example: RenshuuExampleSentence): CreateSentenceInput {
  return {
    text: example.text,
    translation: example.translation,
    language: "Japanese",
    tags: "renshuu",
    notes: `From Renshuu #${example.id}`,
    authorship: "sentence_bank",
    externalProvider: "renshuu",
    externalId: String(example.id),
  };
}

/**
 * Search Renshuu's example-sentence bank (using the learner's stored API key) and import the chosen
 * sentences as the kind they pick. The server-generated furigana previews here; the import
 * regenerates it (with vocab overrides). Parallels {@link ./TatoebaImportDialog}.
 */
export function RenshuuImportDialog(
  props: {
    /** Control the dialog externally (e.g. from a menu item); omit for the built-in trigger button. */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
  } = {},
) {
  const search = useRenshuuExamples();
  return (
    <SentenceImportDialog
      {...props}
      title="Import sentences from Renshuu"
      description="Search Renshuu’s example sentences and add the ones you pick. Uncommon kanji are normalized to the usual spelling and furigana is generated."
      triggerLabel="Import from Renshuu"
      searchAriaLabel="Renshuu search"
      search={search}
      toInput={toInput}
      footer={
        <p className="text-xs text-muted-foreground">
          Examples from{" "}
          <a
            href="https://www.renshuu.org"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            Renshuu
          </a>
        </p>
      }
    />
  );
}
