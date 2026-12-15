import type { CreateParseTemplateInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createParseTemplateJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, str } from "@/routes/schemas/docs";
import { idParams } from "@/routes/schemas/params";
import {
  createParseTemplate,
  deleteParseTemplate,
  listParseTemplates,
} from "@/services/parse-templates";

const createTemplateBody = describeProps(createParseTemplateJsonSchema, {
  name: "Template name. Required.",
  target: "What each item becomes: `sentence` or `vocab`.",
  body: "The template: lines with `{{field}}` tags and literal text, e.g. `{{text}}` then `{{translation}}`. One template line per line of an item.",
  boundary:
    "How items are split: `fixed` (every N lines, N = the template's line count) or `blank` (blank lines separate items).",
  ignoreBlankLines: "Drop blank lines before splitting.",
});

const docs = crudDocs(
  "Template",
  entitySchema(
    "A saved capture-parsing template: how pasted or OCR'd text splits into sentences or vocab.",
    {
      id: str("Template id (UUID)."),
      createdAt: str("Created (ISO timestamp)."),
    },
    createTemplateBody,
  ),
);

/** Routes for saved parse templates, mounted under `/api/parse-templates`. */
export async function parseTemplateRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/parse-templates",
    {
      schema: {
        tags: ["parse-templates"],
        summary: "List parse templates",
        description: "Newest first. Parsing itself runs in the browser.",
      },
      config: docs.list,
    },
    async () => listParseTemplates(),
  );

  app.post(
    "/api/parse-templates",
    {
      schema: {
        tags: ["parse-templates"],
        summary: "Save a parse template",
        description: "Templates can't be edited; delete and save again.",
        body: createTemplateBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const created = await createParseTemplate(req.body as CreateParseTemplateInput);
      return reply.code(201).send(created);
    },
  );

  app.delete(
    "/api/parse-templates/:id",
    {
      schema: {
        tags: ["parse-templates"],
        summary: "Delete a parse template",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteParseTemplate(idOf(req));
      if (!deleted) return notFound(reply, "Template");
      return reply.code(204).send();
    },
  );
}
