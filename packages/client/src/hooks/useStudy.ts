import type { UpdateStudySettingsInput } from "@sentence-bank/types";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { studyApi } from "@/lib/api";

const STUDY_SETTINGS_KEY = ["settings", "study"] as const;

/** The LLM call log, newest first; `path` narrows to calls whose path starts with it. */
export function useStudyLog(filters: { path?: string;
  since?: string; }) {
  return useQuery({
    queryKey: ["study-log", filters],
    queryFn: () => studyApi.log(filters),
  });
}

/** The study API settings (the public base URL used for absolute links). */
export function useStudySettings() {
  return useQuery({
    queryKey: STUDY_SETTINGS_KEY,
    queryFn: studyApi.getSettings,
  });
}

export function useUpdateStudySettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateStudySettingsInput) => studyApi.updateSettings(input),
    onSuccess: data => queryClient.setQueryData(STUDY_SETTINGS_KEY, data),
  });
}
