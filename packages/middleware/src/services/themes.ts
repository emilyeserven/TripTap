import { asc } from "drizzle-orm";
import type {
  CreateThemeInput,
  Theme,
} from "@sentence-bank/types";
import { themes } from '@/db/schema';
import type { ThemeRow } from '@/db/schema';
import { crudService } from "@/services/crud";
import { toIso } from "@/services/rows";

/** Map a DB row to the shared `Theme` wire type. */
function toTheme(row: ThemeRow): Theme {
  return {
    id: row.id,
    name: row.name,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

/** Drizzle insert shape for one theme row, from the create input. */
function toInsert(input: CreateThemeInput) {
  return {
    name: input.name,
  };
}

const crud = crudService(themes, {
  toWire: toTheme,
  toInsert,
  orderBy: [asc(themes.name)],
});

/** List themes, alphabetically by name. */
export const listThemes = crud.list;
export const getTheme = crud.get;
export const createTheme = crud.create;
export const updateTheme = crud.update;
export const deleteTheme = crud.remove;
