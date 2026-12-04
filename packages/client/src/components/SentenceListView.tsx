import type { Sentence, SentenceList } from "@sentence-bank/types";

import { effectiveShadowable } from "@sentence-bank/types";
import { Link } from "@tanstack/react-router";
import { Repeat2, Volume2, X } from "lucide-react";

import { speak } from "@/components/ai-lesson/speak";
import { ShadowableToggle } from "@/components/ShadowableToggle";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useUpdateSentenceList } from "@/hooks/useSentenceLists";
import { useSentences } from "@/hooks/useSentences";

interface Member {
  id: string;
  text: string;
  translation: string | null;
  sentence: Sentence;
}

/**
 * View of a sentence list: its notes plus every member sentence, resolved from the
 * unified sentences store (any kind — for a corrected mine-kind sentence the fix is what is shown and
 * shadowed). Each row carries its shadowable picker; "Practice this list" appears once at least one
 * member is shadowable (the session's script skips the rest). Each row can be removed from the list (which PATCHes the list's id array); ids that no
 * longer resolve are silently dropped.
 */
export function SentenceListView({
  list,
}: {
  list: SentenceList;
}) {
  const {
    data: sentences,
  } = useSentences();
  const update = useUpdateSentenceList();

  const byId = new Map((sentences ?? []).map(s => [s.id, s] as const));

  const members: Member[] = list.sentenceIds
    .map(id => byId.get(id))
    .filter((s): s is Sentence => s !== undefined)
    .map(s => ({
      id: s.id,
      text: s.correction?.trim() ? s.correction : s.text,
      translation: s.translation,
      sentence: s,
    }));
  const shadowableCount = members.filter(m => effectiveShadowable(m.sentence) !== false).length;

  const removeMember = (id: string) => {
    update.mutate({
      id: list.id,
      input: {
        sentenceIds: list.sentenceIds.filter(x => x !== id),
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{list.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {members.length} {members.length === 1 ? "sentence" : "sentences"}
            {shadowableCount < members.length
              ? ` · ${shadowableCount} shadowable`
              : null}
          </p>
          {list.notes
            ? <p className="mt-2 text-sm whitespace-pre-wrap">{list.notes}</p>
            : null}
        </div>
        {shadowableCount > 0
          ? (
            <Button asChild>
              <Link
                to="/shadowing-sessions/new"
                search={{
                  listId: list.id,
                }}
              >
                <Repeat2 className="size-4" />
                Practice this list
              </Link>
            </Button>
          )
          : null}
      </div>

      {members.length === 0
        ? (
          <p className="text-muted-foreground">
            No sentences yet. Add some from the
            {" "}
            <Link
              to="/sentences"
              className="underline"
            >
              Sentences
            </Link>
            {" "}
            page using the “Add to sentence list” button on a card.
          </p>
        )
        : (
          <div className="space-y-3">
            {members.map(m => (
              <Card key={m.id}>
                <CardContent
                  className="flex items-start justify-between gap-3 p-4"
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-6 shrink-0 translate-y-0.5"
                      aria-label="Hear"
                      onClick={() => speak(m.text)}
                    >
                      <Volume2 className="size-4" />
                    </Button>
                    <div className="min-w-0">
                      <p className="text-lg font-semibold">{m.text}</p>
                      {m.translation
                        ? <p className="text-sm text-muted-foreground">{m.translation}</p>
                        : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <ShadowableToggle sentence={m.sentence} />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 shrink-0 text-muted-foreground"
                      aria-label="Remove from this list"
                      disabled={update.isPending}
                      onClick={() => removeMember(m.id)}
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
    </div>
  );
}
