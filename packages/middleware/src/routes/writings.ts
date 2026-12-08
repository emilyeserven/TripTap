import type { CreateWritingInput, UpdateWritingInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createWritingJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createWriting,
  deleteWriting,
  getWriting,
  listWritings,
  updateWriting,
} from "@/services/writings";

const createWritingBody = describeProps(createWritingJsonSchema, {
  text: "The free-write body; may span several sentences and lines. Required (may be empty).",
  language: "Target language, e.g. `Japanese`. Required.",
  date: "The day it was worked on, `YYYY-MM-DD`. Required.",
  title: "Optional name; the app falls back to the date.",
  meaning: "What the learner intended to say.",
  comments: "Additional notes.",
  readyToReview: "Flagged ready for review. Defaults to false.",
  terms: "Bookmarks-app tags the writing targets.",
  corrections:
    "Inline corrections: `{ id, original, corrected, note?, marks?, mySentenceId? }`. `mySentenceId` is set once a correction is promoted to My Sentences. Replaced whole on PATCH.",
  promptTitle: "Title of the writing prompt it was started from (snapshotted), or null.",
  promptText: "Body of that prompt (snapshotted), or null.",
});

const updateWritingBody = updateBodyOf(createWritingBody);

const docs = crudDocs(
  "Writing",
  entitySchema(
    "A free writing (My Writing): a body of text with inline corrections.",
    rowFields("Writing"),
    createWritingBody,
  ),
);

/** CRUD routes for writings (free-form learner writing), mounted under `/api/writings`. */
export async function writingRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/writings",
    {
      schema: {
        tags: ["writings"],
        summary: "List writings",
      },
      config: docs.list,
    },
    async () => listWritings(),
  );

  app.get(
    "/api/writings/:id",
    {
      schema: {
        tags: ["writings"],
        summary: "One writing",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const writing = await getWriting(idOf(req));
      if (!writing) return notFound(reply, "Writing");
      return writing;
    },
  );

  app.post(
    "/api/writings",
    {
      schema: {
        tags: ["writings"],
        summary: "Create a writing",
        body: createWritingBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateWritingInput;
      const created = await createWriting(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/writings/:id",
    {
      schema: {
        tags: ["writings"],
        summary: "Update a writing (partial)",
        description:
          "Send only the fields to change. `corrections` and `terms` are replaced whole.",
        params: idParams,
        body: updateWritingBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateWriting(idOf(req), req.body as UpdateWritingInput);
      if (!updated) return notFound(reply, "Writing");
      return updated;
    },
  );

  app.delete(
    "/api/writings/:id",
    {
      schema: {
        tags: ["writings"],
        summary: "Delete a writing",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteWriting(idOf(req));
      if (!deleted) return notFound(reply, "Writing");
      return reply.code(204).send();
    },
  );
}
