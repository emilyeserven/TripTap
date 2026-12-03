import type { FastifyInstance } from "fastify";
import { idOf, notFound } from "@/routes/handlers";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import type {
  CreateSentenceListInput,
  UpdateSentenceListInput,
} from "@sentence-bank/types";
import { createSentenceListJsonSchema } from "@sentence-bank/types";
import {
  createSentenceList,
  deleteSentenceList,
  getSentenceList,
  listSentenceLists,
  updateSentenceList,
} from "@/services/sentence-lists";

const createSentenceListBody = createSentenceListJsonSchema;

const updateSentenceListBody = updateBodyOf(createSentenceListBody);

/** CRUD routes for sentence lists (named collections of sentences), under `/api/sentence-lists`. */
export async function sentenceListRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/sentence-lists", {
    schema: {
      tags: ["sentence-lists"],
    },
  }, async () => listSentenceLists());

  app.get("/api/sentence-lists/:id", {
    schema: {
      tags: ["sentence-lists"],
      params: idParams,
    },
  }, async (req, reply) => {
    const list = await getSentenceList(idOf(req));
    if (!list) return notFound(reply, "Sentence list");
    return list;
  });

  app.post("/api/sentence-lists", {
    schema: {
      tags: ["sentence-lists"],
      body: createSentenceListBody,
    },
  }, async (req, reply) => {
    const input = req.body as CreateSentenceListInput;
    const created = await createSentenceList(input);
    return reply.code(201).send(created);
  });

  app.patch("/api/sentence-lists/:id", {
    schema: {
      tags: ["sentence-lists"],
      params: idParams,
      body: updateSentenceListBody,
    },
  }, async (req, reply) => {
    const updated = await updateSentenceList(idOf(req), req.body as UpdateSentenceListInput);
    if (!updated) return notFound(reply, "Sentence list");
    return updated;
  });

  app.delete("/api/sentence-lists/:id", {
    schema: {
      tags: ["sentence-lists"],
      params: idParams,
    },
  }, async (req, reply) => {
    const deleted = await deleteSentenceList(idOf(req));
    if (!deleted) return notFound(reply, "Sentence list");
    return reply.code(204).send();
  });
}
