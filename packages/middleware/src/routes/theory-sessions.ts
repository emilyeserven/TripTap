import type { CreateTheorySessionInput, UpdateTheorySessionInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createTheorySessionJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createTheorySession,
  deleteTheorySession,
  getTheorySession,
  listTheorySessions,
  updateTheorySession,
} from "@/services/theory-sessions";

const createSessionBody = describeProps(createTheorySessionJsonSchema, {
  date: "The day it happened, `YYYY-MM-DD`. Required. Lists sort by this, newest first.",
  entryMode:
    "How XP is counted: `pages` (uses `pages` + `density`) or `words` (uses `wordCount`). Required.",
  title: "Optional name.",
  pages: "Pages covered (pages mode).",
  density:
    "How dense the pages were: `dense`, `medium` or `light`; scales per-page XP (pages mode).",
  wordCount: "Words covered (words mode).",
  notesCount: "How many notes were taken; each earns a little XP. Defaults to 0.",
  notes: "Free notes about the session (no XP).",
  learningArea:
    "Learning area its XP feeds (Speaking, Listening, Reading, Writing, Grammar, Vocabulary); null means Grammar.",
});

const updateSessionBody = updateBodyOf(createSessionBody);

const docs = crudDocs(
  "Theory session",
  entitySchema(
    "A Theory Session: logged grammar/theory study time (a textbook chapter, an explainer), scored by pages or by words.",
    rowFields("Theory session"),
    createSessionBody,
  ),
);

/** CRUD routes for Theory study sessions, mounted under `/api/theory-sessions`. */
export async function theorySessionRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/theory-sessions",
    {
      schema: {
        tags: ["theory-sessions"],
        summary: "List theory sessions",
        description: "Newest first (by `date`, then creation).",
      },
      config: docs.list,
    },
    async () => listTheorySessions(),
  );

  app.get(
    "/api/theory-sessions/:id",
    {
      schema: {
        tags: ["theory-sessions"],
        summary: "One theory session",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const session = await getTheorySession(idOf(req));
      if (!session) return notFound(reply, "Theory session");
      return session;
    },
  );

  app.post(
    "/api/theory-sessions",
    {
      schema: {
        tags: ["theory-sessions"],
        summary: "Create a theory session",
        body: createSessionBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateTheorySessionInput;
      const created = await createTheorySession(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/theory-sessions/:id",
    {
      schema: {
        tags: ["theory-sessions"],
        summary: "Update a theory session (partial)",
        params: idParams,
        body: updateSessionBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateTheorySession(idOf(req), req.body as UpdateTheorySessionInput);
      if (!updated) return notFound(reply, "Theory session");
      return updated;
    },
  );

  app.delete(
    "/api/theory-sessions/:id",
    {
      schema: {
        tags: ["theory-sessions"],
        summary: "Delete a theory session",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteTheorySession(idOf(req));
      if (!deleted) return notFound(reply, "Theory session");
      return reply.code(204).send();
    },
  );
}
