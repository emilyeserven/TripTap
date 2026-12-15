import { themesApi } from "@/lib/api";

import { createEntityHooks } from "./createEntityHooks";

const hooks = createEntityHooks({
  key: ["themes"] as const,
  api: themesApi,
  label: "theme",
});

export const useThemes = hooks.useList;
export const useCreateTheme = hooks.useCreate;
export const useUpdateTheme = hooks.useUpdate;
export const useDeleteTheme = hooks.useRemove;
