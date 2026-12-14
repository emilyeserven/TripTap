import type { CreateChunkCardInput, UpdateChunkCardInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { idOf, notFound } from "@/routes/handlers";
import {
  chunkCardDocs as docs,
  chunkCardFieldDescriptions,
  createChunkCardBody,
} from "@/routes/schemas/correction-docs";
import { idParams } from "@/routes/schemas/params";
import {
  createChunkCard,
  deleteChunkCard,
  getChunkCard,
  listChunkCards,
  updateChunkCard,
  VolumeCapError,
} from "@/services/chunk-cards";

const formatEnum = ["situation_production", "cloze"] as const;

const updateChunkCardBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    correctionId: {
      type: ["string", "null"],
      format: "uuid",
      description: chunkCardFieldDescriptions.correctionId,
    },
    chunk: {
      type: "string",
      minLength: 1,
      description: chunkCardFieldDescriptions.chunk,
    },
    gloss: {
      type: "string",
      description: chunkCardFieldDescriptions.gloss,
    },
    format: {
      type: "string",
      enum: formatEnum,
      description: chunkCardFieldDescriptions.format,
    },
    prompt: {
      type: "string",
      minLength: 1,
      description: chunkCardFieldDescriptions.prompt,
    },
    answer: {
      type: "string",
      minLength: 1,
      description: chunkCardFieldDescriptions.answer,
    },
    wrongForm: {
      type: ["string", "null"],
      description: chunkCardFieldDescriptions.wrongForm,
    },
    exportedAt: {
      type: ["string", "null"],
      description: "Last Anki export (ISO timestamp), or null.",
    },
  },
} as const;

const listChunkCardsQuery = {
  type: "object",
  properties: {
    batchId: {
      type: "string",
      format: "uuid",
      description: "Only this capture batch.",
    },
  },
} as const;

/** CRUD routes for chunk cards, mounted under `/api/chunk-cards`. */
export async function chunkCardsRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/chunk-cards",
    {
      schema: {
        tags: ["chunk-cards"],
        summary: "List phrase cards",
        description: "Newest first; `batchId` scopes to one capture session.",
        querystring: listChunkCardsQuery,
      },
      config: docs.list,
    },
    async req => {
      const { batchId } = req.query as { batchId?: string };
      return listChunkCards({
        batchId,
      });
    },
  );

  app.get(
    "/api/chunk-cards/:id",
    {
      schema: {
        tags: ["chunk-cards"],
        summary: "One phrase card",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const card = await getChunkCard(idOf(req));
      if (!card) return notFound(reply, "Chunk card");
      return card;
    },
  );

  app.post(
    "/api/chunk-cards",
    {
      schema: {
        tags: ["chunk-cards"],
        summary: "Create a phrase card",
        description:
          "At most 3 per capture batch (400 beyond that): triage is meant to throw most corrections away.",
        body: createChunkCardBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      try {
        const created = await createChunkCard(req.body as CreateChunkCardInput);
        return reply.code(201).send(created);
      } catch (err) {
        if (err instanceof VolumeCapError)
          return reply.code(400).send({
            message: err.message,
          });
        throw err;
      }
    },
  );

  app.patch(
    "/api/chunk-cards/:id",
    {
      schema: {
        tags: ["chunk-cards"],
        summary: "Update a phrase card (partial)",
        description: "The batch can't change.",
        params: idParams,
        body: updateChunkCardBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateChunkCard(idOf(req), req.body as UpdateChunkCardInput);
      if (!updated) return notFound(reply, "Chunk card");
      return updated;
    },
  );

  app.delete(
    "/api/chunk-cards/:id",
    {
      schema: {
        tags: ["chunk-cards"],
        summary: "Delete a phrase card",
        description: "Frees a slot under its batch's cap.",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteChunkCard(idOf(req));
      if (!deleted) return notFound(reply, "Chunk card");
      return reply.code(204).send();
    },
  );
}
