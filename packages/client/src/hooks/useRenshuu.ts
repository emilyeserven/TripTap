import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

import { renshuuApi } from "../lib/api";

/**
 * Searches Renshuu's example-sentence bank for a word (using the learner's stored API key). A
 * mutation because it's an explicit "Find examples" click against an external host, not per-keystroke.
 */
export function useRenshuuExamples() {
  return useMutation({
    mutationFn: (query: string) => renshuuApi.search(query),
    onError: err =>
      toast.error("Couldn't reach Renshuu", {
        description: err instanceof Error ? err.message : undefined,
      }),
  });
}

/**
 * Searches Renshuu's grammar dictionary, to find the entry a grammar point links to. A mutation for
 * the same reason as {@link useRenshuuExamples}: one explicit "Find on Renshuu" click.
 */
export function useRenshuuGrammarSearch() {
  return useMutation({
    mutationFn: (query: string) => renshuuApi.grammarSearch(query),
    onError: err =>
      toast.error("Couldn't reach Renshuu", {
        description: err instanceof Error ? err.message : undefined,
      }),
  });
}
