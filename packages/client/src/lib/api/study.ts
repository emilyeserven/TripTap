/** The LLM-facing study API, as the UI uses it: the call log page and the study settings. */
import type {
  DailyStudyOptions,
  StudyApiLogEntry,
  StudySettings,
  UpdateStudySettingsInput,
} from "@sentence-bank/types";

import { request } from "./request";

/** This browser's time zone, the way every study endpoint takes it. */
function tzQuery(): string {
  return new URLSearchParams({
    tzOffsetMinutes: String(new Date().getTimezoneOffset()),
  }).toString();
}

export const studyApi = {
  /** The same payload the LLM gets, computed for this browser's time zone. */
  dailyOptions: () =>
    request<DailyStudyOptions>(`/study/daily-options?${tzQuery()}&renshuu=false&verbose=true`),
  /**
   * A dry run of what the LLM would get right now (`preview=true`: no snapshot saved, not logged).
   */
  previewDailyOptions: (options: { verbose: boolean; renshuu: boolean }) => {
    const params = new URLSearchParams(tzQuery());
    params.set("preview", "true");
    params.set("verbose", String(options.verbose));
    params.set("renshuu", String(options.renshuu));
    return request<unknown>(`/study/daily-options?${params.toString()}`);
  },
  log: (filters: { path?: string; since?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.path) params.set("path", filters.path);
    if (filters.since) params.set("since", filters.since);
    const query = params.toString();
    return request<StudyApiLogEntry[]>(`/study/log${query ? `?${query}` : ""}`);
  },
  /** Archive the main goal and promote the next; returns the refreshed day. */
  advanceGoal: () =>
    request<DailyStudyOptions>(`/study/goals/advance?${tzQuery()}&verbose=true`, {
      method: "POST",
    }),
  getSettings: () => request<StudySettings>("/settings/study"),
  updateSettings: (input: UpdateStudySettingsInput) =>
    request<StudySettings>("/settings/study", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
};
