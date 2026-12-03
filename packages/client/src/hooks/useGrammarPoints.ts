import type {
  CondenseDecision,
  GrammarPointStatus,
  UpdateGrammarPointInput,
} from "@sentence-bank/types";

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

/** One grammar point by id. Ids match the grammar note or AI-lesson pattern the point came from. */
export function useGrammarPoint(id: string) {
  return useQuery({
    queryKey: [...GRAMMAR_POINTS_KEY, "one", id],
    queryFn: () => grammarPointsApi.get(id),
  });
}

/** Patch one grammar point (its Renshuu id, text, status…); refreshes every grammar-point query. */
export function useUpdateGrammarPoint() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id, input,
    }: { id: string;
      input: UpdateGrammarPointInput; }) => grammarPointsApi.update(id, input),
    onSuccess: () => queryClient.invalidateQueries({
      queryKey: GRAMMAR_POINTS_KEY,
    }),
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
