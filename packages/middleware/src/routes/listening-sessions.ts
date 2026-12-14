import type {
  CreateListeningSessionInput,
  UpdateListeningSessionInput,
} from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createListeningSessionJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createListeningSession,
  deleteListeningSession,
  getListeningSession,
  listListeningSessions,
  updateListeningSession,
} from "@/services/listening-sessions";

const createListeningSessionBody = describeProps(createListeningSessionJsonSchema, {
  title: "Name. Required.",
  language: "Target language, e.g. `Japanese`. Required.",
  date: "The day it happened, `YYYY-MM-DD`. Required. Lists sort by this, newest first.",
  videoUrl: "The YouTube URL played, or null.",
  bookmarkId: "The bookmarks-app bookmark it was based on (e.g. the video or book), or null.",
  bookmarkTitle:
    "That bookmark's title, captured when picked (so display needs no bookmarks call).",
  bookmarkUrl: "That bookmark's URL, captured when picked.",
  section:
    "The bookmark section it focused on: `{ id, label, type: name|url|page|timestamp, startValue?, endValue? }`, or null.",
  entries:
    "Timestamped notes: `{ id, text, context?, timestampMs, mode: typing-start|submit, source: video|stopwatch }[]`. Replaced whole on PATCH.",
  passive:
    "true: just listened, no notes; XP is per minute (`durationMinutes`). false (default): XP per note.",
  durationMinutes: "Minutes listened, for a passive session. Defaults to 0.",
  terms:
    "Bookmarks-app tags on the session: `{ id, name, kind, sourceId, sourceLabel, category }[]`.",
  learningArea:
    "Learning area its XP feeds (Speaking, Listening, Reading, Writing, Grammar, Vocabulary); null means Listening.",
  countsTowardXp: "When false, the session earns no XP. Defaults to true.",
});

const updateListeningSessionBody = updateBodyOf(createListeningSessionBody);

const docs = crudDocs(
  "Listening session",
  entitySchema(
    "A listening session: a video listened along to, with timestamped notes (active) or just minutes listened (passive).",
    rowFields("Listening session"),
    createListeningSessionBody,
  ),
);

/** CRUD routes for listening (Listen and Shadow) sessions, mounted under `/api/listening-sessions`. */
export async function listeningSessionsRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/listening-sessions",
    {
      schema: {
        tags: ["listening-sessions"],
        summary: "List listening sessions",
        description: "Newest first (by `date`, then creation).",
      },
      config: docs.list,
    },
    async () => listListeningSessions(),
  );

  app.get(
    "/api/listening-sessions/:id",
    {
      schema: {
        tags: ["listening-sessions"],
        summary: "One listening session",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const session = await getListeningSession(idOf(req));
      if (!session) return notFound(reply, "Listening session");
      return session;
    },
  );

  app.post(
    "/api/listening-sessions",
    {
      schema: {
        tags: ["listening-sessions"],
        summary: "Create a listening session",
        body: createListeningSessionBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateListeningSessionInput;
      const created = await createListeningSession(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/listening-sessions/:id",
    {
      schema: {
        tags: ["listening-sessions"],
        summary: "Update a listening session (partial)",
        description: "Send only the fields to change. `entries` and `terms` are replaced whole.",
        params: idParams,
        body: updateListeningSessionBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateListeningSession(
        idOf(req),
        req.body as UpdateListeningSessionInput,
      );
      if (!updated) return notFound(reply, "Listening session");
      return updated;
    },
  );

  app.delete(
    "/api/listening-sessions/:id",
    {
      schema: {
        tags: ["listening-sessions"],
        summary: "Delete a listening session",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteListeningSession(idOf(req));
      if (!deleted) return notFound(reply, "Listening session");
      return reply.code(204).send();
    },
  );
}
