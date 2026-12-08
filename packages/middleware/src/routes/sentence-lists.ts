import type { CreateSentenceListInput, UpdateSentenceListInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createSentenceListJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createSentenceList,
  deleteSentenceList,
  getSentenceList,
  listSentenceLists,
  updateSentenceList,
} from "@/services/sentence-lists";

const createSentenceListBody = describeProps(createSentenceListJsonSchema, {
  name: "Display name, e.g. `Morning drill`. Required.",
  notes: "Free-text notes about the list.",
  sentenceIds: "Sentence ids (any kind), in order. Replaced whole on PATCH.",
});

const updateSentenceListBody = updateBodyOf(createSentenceListBody);

const docs = crudDocs(
  "Sentence list",
  entitySchema(
    "A sentence list: a named collection of sentences of any kind (formerly Shadowing Lists).",
    rowFields("Sentence list"),
    createSentenceListBody,
  ),
);

/** CRUD routes for sentence lists (named collections of sentences), under `/api/sentence-lists`. */
export async function sentenceListRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/sentence-lists",
    {
      schema: {
        tags: ["sentence-lists"],
        summary: "List sentence lists",
      },
      config: docs.list,
    },
    async () => listSentenceLists(),
  );

  app.get(
    "/api/sentence-lists/:id",
    {
      schema: {
        tags: ["sentence-lists"],
        summary: "One sentence list",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const list = await getSentenceList(idOf(req));
      if (!list) return notFound(reply, "Sentence list");
      return list;
    },
  );

  app.post(
    "/api/sentence-lists",
    {
      schema: {
        tags: ["sentence-lists"],
        summary: "Create a sentence list",
        body: createSentenceListBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateSentenceListInput;
      const created = await createSentenceList(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/sentence-lists/:id",
    {
      schema: {
        tags: ["sentence-lists"],
        summary: "Update a sentence list (partial)",
        description: "Rename, re-note or set membership. `sentenceIds` is replaced whole.",
        params: idParams,
        body: updateSentenceListBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateSentenceList(idOf(req), req.body as UpdateSentenceListInput);
      if (!updated) return notFound(reply, "Sentence list");
      return updated;
    },
  );

  app.delete(
    "/api/sentence-lists/:id",
    {
      schema: {
        tags: ["sentence-lists"],
        summary: "Delete a sentence list",
        description: "Deletes the list only; its sentences stay.",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteSentenceList(idOf(req));
      if (!deleted) return notFound(reply, "Sentence list");
      return reply.code(204).send();
    },
  );
}
