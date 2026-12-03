/**
 * Shared "Sentence List" domain types.
 *
 * A sentence list is a named collection of sentences — any kind from the unified sentences store —
 * for whatever the learner is gathering them for (shadowing practice, review, a lesson topic).
 * Whether a sentence is fit to shadow is a per-sentence property (`Sentence.shadowable`), not list
 * membership; a shadowing session started from a list skips members marked not shadowable. Membership is many-to-many: a sentence can
 * belong to any number of lists, stored inline as one id array. Consumed by both the Fastify API
 * and the React client.
 */

import { z } from "zod";

import { objectJsonSchema } from "./json-schema.js";

/** A named list of sentences. */
export interface SentenceList {
  id: string;
  /** Display name, e.g. "Morning drill". */
  name: string;
  /** Free-text notes about the list. */
  notes: string | null;
  /** Ids of `Sentence`s (any kind) in this list, in insertion order. */
  sentenceIds: string[];
  /** ISO-8601 timestamp of when the list was created. */
  createdAt: string;
  /** ISO-8601 timestamp of the last update. */
  updatedAt: string;
}

/** Payload for creating a sentence list. Only `name` is required. */
export const createSentenceListSchema = z.object({
  name: z.string().min(1),
  notes: z.string().nullable().optional(),
  sentenceIds: z.array(z.guid()).optional(),
});

/** JSON Schema (draft-07) for the create payload, used verbatim as the route body. */
export const createSentenceListJsonSchema = objectJsonSchema(createSentenceListSchema);

export type CreateSentenceListInput = z.infer<typeof createSentenceListSchema>;

/** Payload for partially updating a sentence list (rename, re-note, or set membership). */
export type UpdateSentenceListInput = Partial<CreateSentenceListInput>;
