import type { UpdateStudySettingsInput } from "@sentence-bank/types";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { studyApi } from "@/lib/api";

const STUDY_SETTINGS_KEY = ["settings", "study"] as const;
const DAILY_OPTIONS_KEY = ["study", "daily-options"] as const;
const LEARNER_PROFILE_KEY = ["settings", "profile"] as const;

/**
 * The same day the LLM gets from `GET /api/study/daily-options`. The Today page reads its `goals` and
 * `goalStatus` (resolved grammar points, section progress, the main-goal streak).
 */
export function useStudyDailyOptions() {
  return useQuery({
    queryKey: DAILY_OPTIONS_KEY,
    queryFn: studyApi.dailyOptions,
  });
}

/** Finish the main goal: archive it and promote the first sub goal. */
export function useAdvanceGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: studyApi.advanceGoal,
    onSuccess: (data) => {
      queryClient.setQueryData(DAILY_OPTIONS_KEY, data);
      void queryClient.invalidateQueries({
        queryKey: LEARNER_PROFILE_KEY,
      });
    },
  });
}

/** The LLM call log, newest first; `path` narrows to calls whose path starts with it. */
/** Run a dry-run daily-options call for the LLM log page (nothing saved, nothing logged). */
export function usePreviewDailyOptions() {
  return useMutation({
    mutationFn: studyApi.previewDailyOptions,
  });
}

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
