import { desc } from "drizzle-orm";
import type {
  CreateSentenceListInput,
  SentenceList,
} from "@sentence-bank/types";
import { sentenceLists } from '@/db/schema';
import type { SentenceListRow } from '@/db/schema';
import { crudService } from "@/services/crud";
import { toIso } from "@/services/rows";

/** Map a DB row to the shared `SentenceList` wire type. */
function toSentenceList(row: SentenceListRow): SentenceList {
  return {
    id: row.id,
    name: row.name,
    notes: row.notes,
    sentenceIds: row.sentenceIds ?? [],
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

/** Drizzle insert shape for one sentence-list row, from the create input. */
function toInsert(input: CreateSentenceListInput) {
  return {
    name: input.name,
    notes: input.notes ?? null,
    sentenceIds: input.sentenceIds ?? [],
  };
}

const crud = crudService(sentenceLists, {
  toWire: toSentenceList,
  toInsert,
  orderBy: [desc(sentenceLists.createdAt)],
});

/** List sentence lists, newest first. */
export const listSentenceLists = crud.list;
export const getSentenceList = crud.get;
export const createSentenceList = crud.create;
export const updateSentenceList = crud.update;
export const deleteSentenceList = crud.remove;
