import type { CreateCultureTopicInput, UpdateCultureTopicInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createCultureTopicJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createCultureTopic,
  deleteCultureTopic,
  getCultureTopic,
  listCultureTopics,
  updateCultureTopic,
} from "@/services/culture-topics";

const createCultureTopicBody = describeProps(createCultureTopicJsonSchema, {
  name: "Display name, e.g. `Food`. Required.",
});

const updateCultureTopicBody = updateBodyOf(createCultureTopicBody);

const docs = crudDocs(
  "Culture topic",
  entitySchema(
    "A culture topic (e.g. Food): the flat taxonomy culture notes and AI-lesson culture cards are tagged with.",
    rowFields("Culture topic"),
    createCultureTopicBody,
  ),
);

/** CRUD routes for the culture-topic taxonomy, mounted under `/api/culture-topics`. */
export async function cultureTopicRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/culture-topics",
    {
      schema: {
        tags: ["culture-topics"],
        summary: "List culture topics",
        description: "Sorted by name.",
      },
      config: docs.list,
    },
    async () => listCultureTopics(),
  );

  app.get(
    "/api/culture-topics/:id",
    {
      schema: {
        tags: ["culture-topics"],
        summary: "One culture topic",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const topic = await getCultureTopic(idOf(req));
      if (!topic) return notFound(reply, "Culture topic");
      return topic;
    },
  );

  app.post(
    "/api/culture-topics",
    {
      schema: {
        tags: ["culture-topics"],
        summary: "Create a culture topic",
        body: createCultureTopicBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateCultureTopicInput;
      const created = await createCultureTopic(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/culture-topics/:id",
    {
      schema: {
        tags: ["culture-topics"],
        summary: "Rename a culture topic",
        params: idParams,
        body: updateCultureTopicBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateCultureTopic(idOf(req), req.body as UpdateCultureTopicInput);
      if (!updated) return notFound(reply, "Culture topic");
      return updated;
    },
  );

  app.delete(
    "/api/culture-topics/:id",
    {
      schema: {
        tags: ["culture-topics"],
        summary: "Delete a culture topic",
        description: "Notes and cards keep the id (no FK) and just stop showing the topic.",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteCultureTopic(idOf(req));
      if (!deleted) return notFound(reply, "Culture topic");
      return reply.code(204).send();
    },
  );
}
