/** Culture APIs: user-authored culture notes, the culture-topic taxonomy, and the app-owned themes. */
import type {
  CreateCultureNoteInput,
  CreateCultureTopicInput,
  CreateThemeInput,
  CultureNote,
  CultureTopic,
  Theme,
  UpdateCultureNoteInput,
  UpdateCultureTopicInput,
  UpdateThemeInput,
} from "@sentence-bank/types";

import { crudApi } from "./crud";

export const cultureNotesApi = crudApi<
  CultureNote,
  CreateCultureNoteInput,
  UpdateCultureNoteInput
>("/culture-notes");

export const cultureTopicsApi = crudApi<
  CultureTopic,
  CreateCultureTopicInput,
  UpdateCultureTopicInput
>("/culture-topics");

/** TripTap's own theme tags — the second tag dimension beside the bookmarks-app channels. */
export const themesApi = crudApi<Theme, CreateThemeInput, UpdateThemeInput>("/themes");
