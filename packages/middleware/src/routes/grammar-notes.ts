import type { CreateGrammarNoteInput, UpdateGrammarNoteInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createGrammarNoteJsonSchema, updateGrammarNoteJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import {
  crudDocs,
  describeProps,
  entitySchema,
  errorResponse,
  rowFields,
} from "@/routes/schemas/docs";
import { idParams } from "@/routes/schemas/params";
import {
  createGrammarNote,
  deleteGrammarNote,
  getGrammarNote,
  getGrammarNoteByTagId,
  GrammarNoteExistsError,
  listGrammarNotes,
  updateGrammarNote,
} from "@/services/grammar-notes";

const byTagParams = {
  type: "object",
  required: ["tagId"],
  properties: {
    tagId: {
      type: "string",
      minLength: 1,
      description: "The Grammar-channel tag id.",
    },
  },
} as const;

const createGrammarNoteBody = describeProps(createGrammarNoteJsonSchema, {
  tagId:
    "The Grammar-channel tag id this note is about. One note per tag (409 on a second). Immutable.",
  tagName: "That tag's display name.",
  title: "The surface form, e.g. `は`. Notes with the same title are other usages of it.",
  nuance: "What tells this usage apart, e.g. `topic marker`.",
  summary: "An overview of the grammar point.",
  constructions:
    "Patterns: `{ id, pattern, slots?, meaning?, note? }[]` (`sentenceIds` is legacy). Replaced whole on PATCH.",
  relations:
    "Related grammar: `{ tagId, tagName, kind: similar|antonym, note? }[]`. Replaced whole on PATCH.",
  resources:
    "Resources: `{ id, title, url?, note?, section? }[]` (a bookmark record from the resource channel, or freeform). Replaced whole on PATCH.",
  starred: "Boosts it in Today's suggestions.",
});

// The update body is the create body minus `tagId`; reuse its descriptions.
const updateGrammarNoteBody = describeProps(
  updateGrammarNoteJsonSchema,
  Object.fromEntries(
    Object.entries(createGrammarNoteBody.properties as Record<string, { description: string }>)
      .filter(([key]) => key !== "tagId")
      .map(([key, value]) => [key, value.description]),
  ),
);

const docs = crudDocs(
  "Grammar note",
  entitySchema(
    "A grammar note: the learner's rich note on one grammar usage (one per Grammar-channel tag).",
    rowFields("Grammar note"),
    createGrammarNoteBody,
  ),
);

const createDocs = {
  docResponses: {
    ...docs.create.docResponses,
    409: errorResponse("`A grammar note already exists for this tag`. Update that note instead."),
  },
};

const byTagDocs = {
  docResponses: {
    200: docs.get.docResponses[200],
    404: docs.get.docResponses[404],
  },
};

/** CRUD routes for grammar notes (rich notes on a grammar usage), mounted under `/api/grammar-notes`. */
export async function grammarNoteRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/grammar-notes",
    {
      schema: {
        tags: ["grammar-notes"],
        summary: "List grammar notes",
        description:
          "Sorted by title. For the merged grammar list (notes plus AI-lesson points) use GET /api/grammar-points.",
      },
      config: docs.list,
    },
    async () => listGrammarNotes(),
  );

  app.get(
    "/api/grammar-notes/by-tag/:tagId",
    {
      schema: {
        tags: ["grammar-notes"],
        summary: "The grammar note for a tag",
        description: "Looks a note up by its Grammar-channel tag id.",
        params: byTagParams,
      },
      config: byTagDocs,
    },
    async (req, reply) => {
      const { tagId } = req.params as { tagId: string };
      const note = await getGrammarNoteByTagId(tagId);
      if (!note) return notFound(reply, "Grammar note");
      return note;
    },
  );

  app.get(
    "/api/grammar-notes/:id",
    {
      schema: {
        tags: ["grammar-notes"],
        summary: "One grammar note",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const note = await getGrammarNote(idOf(req));
      if (!note) return notFound(reply, "Grammar note");
      return note;
    },
  );

  app.post(
    "/api/grammar-notes",
    {
      schema: {
        tags: ["grammar-notes"],
        summary: "Create a grammar note",
        description: "One per tag: a second note for the same `tagId` is a 409.",
        body: createGrammarNoteBody,
      },
      config: createDocs,
    },
    async (req, reply) => {
      const input = req.body as CreateGrammarNoteInput;
      try {
        const created = await createGrammarNote(input);
        return reply.code(201).send(created);
      } catch (err) {
        if (err instanceof GrammarNoteExistsError) {
          return reply.code(409).send({
            message: err.message,
          });
        }
        throw err;
      }
    },
  );

  app.patch(
    "/api/grammar-notes/:id",
    {
      schema: {
        tags: ["grammar-notes"],
        summary: "Update a grammar note (partial)",
        description:
          "Send only the fields to change; `tagId` can't change. List fields are replaced whole.",
        params: idParams,
        body: updateGrammarNoteBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateGrammarNote(idOf(req), req.body as UpdateGrammarNoteInput);
      if (!updated) return notFound(reply, "Grammar note");
      return updated;
    },
  );

  app.delete(
    "/api/grammar-notes/:id",
    {
      schema: {
        tags: ["grammar-notes"],
        summary: "Delete a grammar note",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteGrammarNote(idOf(req));
      if (!deleted) return notFound(reply, "Grammar note");
      return reply.code(204).send();
    },
  );
}
