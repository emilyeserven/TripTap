import type { Sentence } from "@sentence-bank/types";

import {
  effectiveTextLevel,
  SENTENCE_AUTHORSHIP_INFO,
  SENTENCE_BANK_PROVIDER_LABELS,
  SENTENCE_SORT_STATE_LABELS,
  sentenceBankUrl,
  TEXT_LEVEL_LABELS,
} from "@sentence-bank/types";
import { ExternalLink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useSources } from "@/hooks/useSources";

/**
 * How far a sentence can be trusted, as badges: who wrote it, graded or native (the sentence's own
 * override, else its Origin's inherited level), the link back to its sentence bank, and a marker
 * while it is unsorted or set aside. A kept sentence shows no sorting badge, since that is the
 * resting state.
 */
export function SentenceTrustBadges({
  sentence,
}: {
  sentence: Pick<
    Sentence,
    "authorship" | "textLevel" | "sourceId" | "sortState" | "externalProvider" | "externalId"
  >;
}) {
  const {
    data: sources,
  } = useSources();
  const level = effectiveTextLevel(sentence, sources ?? []);
  const author = sentence.authorship ? SENTENCE_AUTHORSHIP_INFO[sentence.authorship] : null;
  const provider = sentence.externalProvider;
  const externalId = sentence.externalId;
  const bankUrl = provider && externalId ? sentenceBankUrl(provider, externalId) : null;
  const bankLabel = provider && externalId
    ? `${SENTENCE_BANK_PROVIDER_LABELS[provider]} #${externalId}`
    : null;

  return (
    <>
      {author
        ? (
          <Badge
            variant={sentence.authorship === "ai" || sentence.authorship === "me" ? "outline" : "secondary"}
            title={author.description}
          >
            Written by:
            {" "}
            {author.label}
          </Badge>
        )
        : null}
      {level
        ? (
          <Badge
            variant="outline"
            title={sentence.textLevel ? "Set on this sentence" : "Inherited from its Origin"}
          >
            {TEXT_LEVEL_LABELS[level]}
          </Badge>
        )
        : null}
      {bankLabel
        ? bankUrl
          ? (
            <a
              href={bankUrl}
              target="_blank"
              rel="noreferrer"
              className="
                inline-flex items-center gap-1 underline underline-offset-2
                hover:text-foreground
              "
            >
              {bankLabel}
              <ExternalLink className="size-3" />
            </a>
          )
          : <span>{bankLabel}</span>
        : null}
      {sentence.sortState === "kept"
        ? null
        : <Badge variant="outline">{SENTENCE_SORT_STATE_LABELS[sentence.sortState]}</Badge>}
    </>
  );
}
