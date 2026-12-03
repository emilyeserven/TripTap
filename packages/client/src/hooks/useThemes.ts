import { createEntityHooks } from "./createEntityHooks";

import { themesApi } from "@/lib/api";

const hooks = createEntityHooks({
  key: ["themes"] as const,
  api: themesApi,
  label: "theme",
});

export const useThemes = hooks.useList;
export const useCreateTheme = hooks.useCreate;
export const useUpdateTheme = hooks.useUpdate;
export const useDeleteTheme = hooks.useRemove;
