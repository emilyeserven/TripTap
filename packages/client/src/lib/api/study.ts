/** The LLM-facing study API, as the UI uses it: the call log page and the study settings. */
import type {
  DailyStudyOptions,
  StudyApiLogEntry,
  StudySettings,
  UpdateStudySettingsInput,
} from "@sentence-bank/types";

import { request } from "./request";

export const studyApi = {
  /** The same payload the LLM gets, computed for this browser's time zone. */
  dailyOptions: () => {
    const params = new URLSearchParams({
      tzOffsetMinutes: String(new Date().getTimezoneOffset()),
    });
    return request<DailyStudyOptions>(`/study/daily-options?${params.toString()}`);
  },
  log: (filters: { path?: string;
    since?: string; } = {}) => {
    const params = new URLSearchParams();
    if (filters.path) params.set("path", filters.path);
    if (filters.since) params.set("since", filters.since);
    const query = params.toString();
    return request<StudyApiLogEntry[]>(`/study/log${query ? `?${query}` : ""}`);
  },
  getSettings: () => request<StudySettings>("/settings/study"),
  updateSettings: (input: UpdateStudySettingsInput) =>
    request<StudySettings>("/settings/study", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
};
