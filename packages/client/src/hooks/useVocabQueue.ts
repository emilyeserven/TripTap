import type { BlockWordInput, OfferWordInput, RenshuuWordStatus } from "@sentence-bank/types";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { vocabQueueApi } from "../lib/api";

const BLOCKLIST_KEY = ["vocab-blocklist"] as const;

/** Every queue action can move a word between tabs and on/off the blocklist, so refresh both. */
function useQueueInvalidator() {
  const queryClient = useQueryClient();
  return () => {
    for (const queryKey of [["vocab"], BLOCKLIST_KEY]) {
      queryClient.invalidateQueries({
        queryKey,
      });
    }
  };
}

export function useVocabBlocklist() {
  return useQuery({
    queryKey: BLOCKLIST_KEY,
    queryFn: vocabQueueApi.blocklist,
  });
}

/** Queue words from any source; the server skips blocklisted and already-known ones. */
export function useOfferWords() {
  const onSuccess = useQueueInvalidator();
  return useMutation({
    mutationFn: (words: OfferWordInput[]) => vocabQueueApi.offer(words),
    onSuccess,
  });
}

export function useMarkVocabAdded() {
  const onSuccess = useQueueInvalidator();
  return useMutation({
    mutationFn: (ids: string[]) => vocabQueueApi.markAdded(ids),
    onSuccess,
  });
}

export function useCheckRenshuu() {
  const onSuccess = useQueueInvalidator();
  return useMutation({
    mutationFn: (ids: string[]) => vocabQueueApi.checkRenshuu(ids),
    onSuccess,
  });
}

export function useEjectVocab() {
  const onSuccess = useQueueInvalidator();
  return useMutation({
    mutationFn: (id: string) => vocabQueueApi.eject(id),
    onSuccess,
  });
}

export function useRestoreVocab() {
  const onSuccess = useQueueInvalidator();
  return useMutation({
    mutationFn: (id: string) => vocabQueueApi.restore(id),
    onSuccess,
  });
}

export function useSetRenshuuStatus() {
  const onSuccess = useQueueInvalidator();
  return useMutation({
    mutationFn: ({
      id, status,
    }: { id: string;
      status: RenshuuWordStatus; }) => vocabQueueApi.setRenshuuStatus(id, status),
    onSuccess,
  });
}

export function useBlockWord() {
  const onSuccess = useQueueInvalidator();
  return useMutation({
    mutationFn: (input: BlockWordInput) => vocabQueueApi.block(input),
    onSuccess,
  });
}

export function useUnblockWord() {
  const onSuccess = useQueueInvalidator();
  return useMutation({
    mutationFn: (id: string) => vocabQueueApi.unblock(id),
    onSuccess,
  });
}
