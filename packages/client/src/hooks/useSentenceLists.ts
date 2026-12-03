import { createEntityHooks } from "./createEntityHooks";

import { sentenceListsApi } from "@/lib/api";

const hooks = createEntityHooks({
  key: ["sentence-lists"] as const,
  api: sentenceListsApi,
  label: "sentence list",
});

export const useSentenceLists = hooks.useList;
/** A single sentence list by id (for its view / edit pages). */
export const useSentenceList = hooks.useOne;
export const useCreateSentenceList = hooks.useCreate;
export const useUpdateSentenceList = hooks.useUpdate;
export const useDeleteSentenceList = hooks.useRemove;
