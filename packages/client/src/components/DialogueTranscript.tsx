import type { DialogueLine } from "@sentence-bank/types";

import { FuriganaScope } from "@/components/ai-lesson/FuriganaScope";
import { DialogueLineBubble } from "@/components/DialogueLineBubble";
import { ChatMessageList } from "@/components/ui/chat-bubble";
import { useHiddenDialogueLines } from "@/hooks/useHiddenDialogueLines";

/**
 * Renders a dialogue as a chat transcript. The learner's own lines ("私"/"Me", plus any
 * `selfSpeakers` the dialogue declares) sit on the right; every other speaker gets a left-hand row
 * with a colour that stays stable for that name.
 *
 * `hiddenSpeakers` is what turns the transcript into a practice tool: those speakers' lines collapse
 * to a placeholder of the same footprint, so the shape of the conversation is still visible while the
 * words are not. Each placeholder reveals on click — one line at a time, so the learner can check
 * themselves as they go without unhiding the rest.
 */
export function DialogueTranscript({
  lines,
  selfSpeakers,
  hiddenSpeakers = [],
  showTranslations = false,
  className,
}: {
  lines: DialogueLine[] | null;
  selfSpeakers?: string[] | null;
  /** Speaker labels whose lines are hidden until individually revealed. */
  hiddenSpeakers?: string[];
  /** When off, translations stay behind the app's standard blur-to-reveal. */
  showTranslations?: boolean;
  className?: string;
}) {
  const { isHidden, reveal } = useHiddenDialogueLines(hiddenSpeakers);

  if (!lines || lines.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing to show yet — add lines like{" "}
        <code className="rounded-sm bg-muted px-1 py-0.5 text-xs">田中さん：こんにちは</code>.
      </p>
    );
  }

  return (
    <FuriganaScope>
      <ChatMessageList className={className}>
        {lines.map(line => (
          <DialogueLineBubble
            key={line.id}
            line={line}
            selfSpeakers={selfSpeakers}
            showTranslation={showTranslations}
            hidden={isHidden(line)}
            onReveal={() => reveal(line.id)}
          />
        ))}
      </ChatMessageList>
    </FuriganaScope>
  );
}
