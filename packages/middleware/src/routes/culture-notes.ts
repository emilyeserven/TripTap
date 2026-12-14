import type { CreateCultureNoteInput, UpdateCultureNoteInput } from "@sentence-bank/types";
import type { FastifyInstance, FastifyReply } from "fastify";

import { createCultureNoteJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import {
  crudDocs,
  describeProps,
  entitySchema,
  errorResponse,
  rowFields,
} from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createCultureNote,
  CultureNoteBodyError,
  deleteCultureNote,
  getCultureNote,
  listCultureNotes,
  updateCultureNote,
} from "@/services/culture-notes";

const createCultureNoteBody = describeProps(createCultureNoteJsonSchema, {
  titleJp: "Japanese heading.",
  titleEn: "English heading.",
  bodyEn:
    "English body. At least one of `bodyEn` / `bodyJa` must be set (400 otherwise, also when a PATCH would clear both).",
  bodyJa: "Japanese body. See `bodyEn`.",
  icon: "Icon key shared with AI-lesson culture cards (e.g. `sparkles`, `home`, `utensils`), or null.",
  terms: "Vocab terms shown as hover chips. Replaced whole on PATCH.",
  topicIds:
    "Culture topic ids (GET /api/culture-topics). No FK: a deleted topic just stops showing. Replaced whole on PATCH.",
});

const updateCultureNoteBody = updateBodyOf(createCultureNoteBody);

/** The at-least-one-body rule lives in the service (a JSON Schema can't guard a PATCH) — map it to 400. */
function handleMissingBody(reply: FastifyReply, err: unknown) {
  if (err instanceof CultureNoteBodyError)
    return reply.code(400).send({
      message: err.message,
    });
  throw err;
}

const docs = crudDocs(
  "Culture note",
  entitySchema(
    "A culture note: a learner-written bilingual note on Japanese culture, tagged with culture topics.",
    rowFields("Culture note"),
    createCultureNoteBody,
  ),
);

const missingBody = errorResponse(
  "Validation failed, or `A culture note needs an English or Japanese body.`",
);
const bodyDocs = {
  create: {
    docResponses: {
      ...docs.create.docResponses,
      400: missingBody,
    },
  },
  update: {
    docResponses: {
      ...docs.update.docResponses,
      400: missingBody,
    },
  },
};

/** CRUD routes for user-authored culture notes, mounted under `/api/culture-notes`. */
export async function cultureNoteRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/culture-notes",
    {
      schema: {
        tags: ["culture-notes"],
        summary: "List culture notes",
        description:
          "Newest first. AI-lesson culture cards are separate (GET /api/ai-lessons/content).",
      },
      config: docs.list,
    },
    async () => listCultureNotes(),
  );

  app.get(
    "/api/culture-notes/:id",
    {
      schema: {
        tags: ["culture-notes"],
        summary: "One culture note",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const note = await getCultureNote(idOf(req));
      if (!note) return notFound(reply, "Culture note");
      return note;
    },
  );

  app.post(
    "/api/culture-notes",
    {
      schema: {
        tags: ["culture-notes"],
        summary: "Create a culture note",
        description: "Needs `bodyEn` or `bodyJa`.",
        body: createCultureNoteBody,
      },
      config: bodyDocs.create,
    },
    async (req, reply) => {
      try {
        const created = await createCultureNote(req.body as CreateCultureNoteInput);
        return await reply.code(201).send(created);
      } catch (err) {
        return handleMissingBody(reply, err);
      }
    },
  );

  app.patch(
    "/api/culture-notes/:id",
    {
      schema: {
        tags: ["culture-notes"],
        summary: "Update a culture note (partial)",
        description: "Send only the fields to change. The note must keep at least one body.",
        params: idParams,
        body: updateCultureNoteBody,
      },
      config: bodyDocs.update,
    },
    async (req, reply) => {
      try {
        const updated = await updateCultureNote(idOf(req), req.body as UpdateCultureNoteInput);
        if (!updated) return notFound(reply, "Culture note");
        return updated;
      } catch (err) {
        return handleMissingBody(reply, err);
      }
    },
  );

  app.delete(
    "/api/culture-notes/:id",
    {
      schema: {
        tags: ["culture-notes"],
        summary: "Delete a culture note",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteCultureNote(idOf(req));
      if (!deleted) return notFound(reply, "Culture note");
      return reply.code(204).send();
    },
  );
}
