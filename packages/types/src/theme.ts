/**
 * **Themes** — TripTap's own flat tag list for *what something is about* (travel, work, food…).
 *
 * Tags have two dimensions. **Channels** (`SentenceTermRef`: vocabulary, grammar, general, resources)
 * are borrowed from the bookmarks app and say which study material an item belongs to. **Themes** are
 * the other axis and live entirely here: a `themes` row, referenced by id from a jsonb `theme_ids`
 * array with no FK (the culture-topics precedent), so deleting a theme degrades gracefully at render
 * time instead of cascading.
 */

import { z } from "zod";

import { objectJsonSchema } from "./json-schema.js";

export interface Theme {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export const createThemeSchema = z.object({
  name: z.string().min(1),
});
export const createThemeJsonSchema = objectJsonSchema(createThemeSchema);

export type CreateThemeInput = z.infer<typeof createThemeSchema>;
export type UpdateThemeInput = Partial<CreateThemeInput>;

/** The ids-on-a-row shape shared by every themed entity. */
export const themeIdsSchema = z.array(z.guid()).nullable();

/** Resolve stored theme ids to themes, dropping ids whose theme was deleted. Order follows `themes`. */
export function resolveThemes(themes: Theme[], ids: string[] | null | undefined): Theme[] {
  if (!ids?.length) return [];
  const wanted = new Set(ids);
  return themes.filter(theme => wanted.has(theme.id));
}
