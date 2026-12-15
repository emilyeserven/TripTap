/** Lesson APIs: tutor lessons, tutors, and AI lessons. */
import type {
  GrammarItem,
  AiLessonContent,
  AiLessonDetail,
  AiLessonImportInput,
  AiLessonSummary,
  CultureItem,
  SentenceTermRef,
  SourceSentenceItem,
  VocabItem,
  VocabRenshuuUpdate,
  Tutor,
  CreateTutorInput,
  UpdateTutorInput,
  Lesson,
  LessonImportInput,
  LessonImportResult,
  CreateLessonInput,
  UpdateLessonInput,
} from "@sentence-bank/types";

import { crudApi } from "./crud";
import { request } from "./request";

export const lessonsApi = {
  ...crudApi<Lesson, CreateLessonInput, UpdateLessonInput>("/lessons"),
  /** Optionally scoped to one tutor. */
  list: (tutorId?: string) =>
    request<Lesson[]>(tutorId ? `/lessons?tutorId=${tutorId}` : "/lessons"),
  /** Write the items kept in the notes-import review (see `types/src/lesson-import.ts`). */
  importNotes: (id: string, input: LessonImportInput) =>
    request<LessonImportResult>(`/lessons/${id}/import`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
};

export const tutorsApi = crudApi<Tutor, CreateTutorInput, UpdateTutorInput>("/tutors");

export const aiLessonsApi = {
  list: () => request<AiLessonSummary[]>("/ai-lessons"),
  content: () => request<AiLessonContent>("/ai-lesson-content"),
  getBySlug: (slug: string) => request<AiLessonDetail>(`/ai-lessons/${slug}`),
  import: (input: AiLessonImportInput) =>
    request<AiLessonDetail>("/ai-lessons/import", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  remove: (id: string) =>
    request<undefined>(`/ai-lessons/${id}`, {
      method: "DELETE",
    }),
  updateVocab: (id: string, patch: VocabRenshuuUpdate) =>
    request<VocabItem>(`/ai-lesson-vocab/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  updateGrammarTerms: (id: string, grammarTerms: SentenceTermRef[] | null) =>
    request<GrammarItem>(`/ai-lesson-grammar/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        grammarTerms,
      }),
    }),
  updateSourceSentenceTerms: (id: string, grammarTerms: SentenceTermRef[] | null) =>
    request<SourceSentenceItem>(`/ai-lesson-source-sentences/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        grammarTerms,
      }),
    }),
  updateCultureTopics: (id: string, topicIds: string[] | null) =>
    request<CultureItem>(`/ai-lesson-culture/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        topicIds,
      }),
    }),
};
