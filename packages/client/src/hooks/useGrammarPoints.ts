import type { RuleLinkChange } from "@/lib/grammar-rule-links";
import type { CondenseDecision, GrammarPointStatus } from "@sentence-bank/types";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { grammarPointsApi } from "@/lib/api";

const GRAMMAR_POINTS_KEY = ["grammar-points"] as const;

/** Grammar points from the master type, optionally one status. */
export function useGrammarPoints(status?: GrammarPointStatus) {
  return useQuery({
    queryKey: [...GRAMMAR_POINTS_KEY, "list", status ?? "all"],
    queryFn: () => grammarPointsApi.list(status),
  });
}

/** The JSON the condensing prompt works from: the settled set and every point still new. */
export function useCondenseExport() {
  return useQuery({
    queryKey: [...GRAMMAR_POINTS_KEY, "condense-export"],
    queryFn: () => grammarPointsApi.condenseExport(),
  });
}

/** Apply reviewed condensing decisions; refreshes every grammar-point query on success. */
export function useApplyCondense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (decisions: CondenseDecision[]) => grammarPointsApi.condenseApply(decisions),
    onSuccess: () => queryClient.invalidateQueries({
      queryKey: GRAMMAR_POINTS_KEY,
    }),
  });
}

/** Every analyzer rule, plus a proposed rule for each settled point. */
export function useRuleLinkSuggestions() {
  const rules = useQuery({
    queryKey: [...GRAMMAR_POINTS_KEY, "rules"],
    queryFn: () => grammarPointsApi.rules(),
  });
  const suggestions = useQuery({
    queryKey: [...GRAMMAR_POINTS_KEY, "rule-link-suggestions"],
    queryFn: () => grammarPointsApi.ruleLinkSuggestions(),
  });
  return {
    rules: rules.data,
    suggestions: suggestions.data,
    isLoading: rules.isLoading || suggestions.isLoading,
    error: rules.error ?? suggestions.error,
  };
}

/** Write reviewed rule links, one PATCH per point; refreshes every grammar-point query after. */
export function useApplyRuleLinks() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (changes: RuleLinkChange[]) => {
      for (const change of changes) {
        await grammarPointsApi.update(change.pointId, {
          ruleSlug: change.ruleSlug,
        });
      }
      return changes.length;
    },
    onSettled: () => queryClient.invalidateQueries({
      queryKey: GRAMMAR_POINTS_KEY,
    }),
  });
}
