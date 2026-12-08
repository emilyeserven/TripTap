import type { CreateWritingPromptInput, UpdateWritingPromptInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createWritingPromptJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import {
  arr,
  crudDocs,
  describeProps,
  entitySchema,
  rowFields,
  validationError,
} from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createWritingPrompt,
  createWritingPromptsMany,
  deleteWritingPrompt,
  getWritingPrompt,
  listWritingPrompts,
  updateWritingPrompt,
} from "@/services/writing-prompts";

const createWritingPromptBody = describeProps(createWritingPromptJsonSchema, {
  title: "Short Japanese title; the app falls back to `text`.",
  titleEn: "Short English title.",
  text: "The prompt in Japanese. Required.",
  textEn: "The English version, revealed on request.",
  difficulty:
    "`Beginner`, `Intermediate`, `Advanced`, `JLPT N6` … `JLPT N1`, or `Other` (the default).",
});

const updateWritingPromptBody = updateBodyOf(createWritingPromptBody);

const bulkWritingPromptsBody = {
  type: "object",
  required: ["writingPrompts"],
  additionalProperties: false,
  properties: {
    writingPrompts: {
      type: "array",
      items: createWritingPromptBody,
      description: "Prompts to create, each shaped like the POST /api/writing-prompts body.",
    },
  },
} as const;

const docs = crudDocs(
  "Writing prompt",
  entitySchema(
    "A writing prompt: a reusable free-write idea, in Japanese with an optional English version.",
    rowFields("Writing prompt"),
    createWritingPromptBody,
  ),
);

const bulkDocs = {
  docResponses: {
    201: arr("Created, in input order.", docs.get.docResponses[200]),
    400: validationError,
  },
};

/** CRUD routes for writing prompts (reusable free-write ideas), mounted under `/api/writing-prompts`. */
export async function writingPromptRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/writing-prompts",
    {
      schema: {
        tags: ["writing-prompts"],
        summary: "List writing prompts",
      },
      config: docs.list,
    },
    async () => listWritingPrompts(),
  );

  app.get(
    "/api/writing-prompts/:id",
    {
      schema: {
        tags: ["writing-prompts"],
        summary: "One writing prompt",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const prompt = await getWritingPrompt(idOf(req));
      if (!prompt) return notFound(reply, "Writing prompt");
      return prompt;
    },
  );

  app.post(
    "/api/writing-prompts",
    {
      schema: {
        tags: ["writing-prompts"],
        summary: "Create a writing prompt",
        body: createWritingPromptBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateWritingPromptInput;
      const created = await createWritingPrompt(input);
      return reply.code(201).send(created);
    },
  );

  app.post(
    "/api/writing-prompts/bulk",
    {
      schema: {
        tags: ["writing-prompts"],
        summary: "Create many writing prompts",
        body: bulkWritingPromptsBody,
      },
      config: bulkDocs,
    },
    async (req, reply) => {
      const { writingPrompts: inputs } = req.body as { writingPrompts: CreateWritingPromptInput[] };
      const created = await createWritingPromptsMany(inputs);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/writing-prompts/:id",
    {
      schema: {
        tags: ["writing-prompts"],
        summary: "Update a writing prompt (partial)",
        params: idParams,
        body: updateWritingPromptBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateWritingPrompt(idOf(req), req.body as UpdateWritingPromptInput);
      if (!updated) return notFound(reply, "Writing prompt");
      return updated;
    },
  );

  app.delete(
    "/api/writing-prompts/:id",
    {
      schema: {
        tags: ["writing-prompts"],
        summary: "Delete a writing prompt",
        description: "Writings started from it keep their snapshot of the prompt.",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteWritingPrompt(idOf(req));
      if (!deleted) return notFound(reply, "Writing prompt");
      return reply.code(204).send();
    },
  );
}
