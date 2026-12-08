import type { CreateReadingSessionInput, UpdateReadingSessionInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createReadingSessionJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createReadingSession,
  deleteReadingSession,
  getReadingSession,
  listReadingSessions,
  updateReadingSession,
} from "@/services/reading-sessions";

const createReadingSessionBody = describeProps(createReadingSessionJsonSchema, {
  title: "Name. Required.",
  language: "Target language, e.g. `Japanese`. Required.",
  date: "The day it happened, `YYYY-MM-DD`. Required. Lists sort by this, newest first.",
  sourceId: "The Origin (`/api/sources`) it came from, or null.",
  page: "Where in the source, e.g. `p. 12–13`.",
  mode: "`freeform` (one translation block), `line-by-line` (uses `lines`) or `summary`. Defaults to freeform.",
  difficulty:
    "`very-easy` (×0.25 XP), `easy` (×0.5), `medium` (×1) or `hard` (×1.25). Null scores as medium.",
  passive:
    "true: just read, no translation; XP is per minute (`timeSpentMinutes`). Either way XP is scaled by difficulty.",
  timeSpentMinutes: "Minutes read, for a passive session. Defaults to 0.",
  passage: "The original text. In line-by-line mode this is what gets split into `lines`.",
  freeformTranslation: "The whole-passage translation (freeform mode).",
  freeformCorrection: "The reference translation for it.",
  freeformNote: "A comment on the freeform translation.",
  freeformVerdict: "Self-assessment against the reference: `correct`, `partial` or `incorrect`.",
  summary: "A summary of the whole passage.",
  lines:
    "Line-by-line breakdown: `{ id, text, translation?, summaryOnly, correction?, note?, verdict?, needsCorrection, grammarTerms? }[]`. Replaced whole on PATCH.",
  wordNotes:
    "Flagged words: `{ id, word, reading?, meaning?, status: shaky|unknown, flashcard, flashcardMadeAt?, mySentenceId? }[]`. A word earns Reading XP only once `mySentenceId` is set (a sentence was written from it). Replaced whole on PATCH.",
  bookmarkId: "The bookmarks-app bookmark it was based on (e.g. the video or book), or null.",
  bookmarkTitle:
    "That bookmark's title, captured when picked (so display needs no bookmarks call).",
  bookmarkUrl: "That bookmark's URL, captured when picked.",
  section:
    "The bookmark section it focused on: `{ id, label, type: name|url|page|timestamp, startValue?, endValue? }`, or null.",
  learningArea:
    "Learning area its XP feeds (Speaking, Listening, Reading, Writing, Grammar, Vocabulary); null means Reading.",
  countsTowardXp: "When false, the session earns no XP. Defaults to true.",
});

const updateReadingSessionBody = updateBodyOf(createReadingSessionBody);

const docs = crudDocs(
  "Reading session",
  entitySchema(
    "A reading session: a passage worked through, with a translation (freeform, line by line or summary) and flagged words.",
    rowFields("Reading session"),
    createReadingSessionBody,
  ),
);

/** CRUD routes for reading sessions, mounted under `/api/reading-sessions`. */
export async function readingSessionsRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/reading-sessions",
    {
      schema: {
        tags: ["reading-sessions"],
        summary: "List reading sessions",
        description: "Newest first (by `date`, then creation).",
      },
      config: docs.list,
    },
    async () => listReadingSessions(),
  );

  app.get(
    "/api/reading-sessions/:id",
    {
      schema: {
        tags: ["reading-sessions"],
        summary: "One reading session",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const session = await getReadingSession(idOf(req));
      if (!session) return notFound(reply, "Reading session");
      return session;
    },
  );

  app.post(
    "/api/reading-sessions",
    {
      schema: {
        tags: ["reading-sessions"],
        summary: "Create a reading session",
        body: createReadingSessionBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateReadingSessionInput;
      const created = await createReadingSession(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/reading-sessions/:id",
    {
      schema: {
        tags: ["reading-sessions"],
        summary: "Update a reading session (partial)",
        description: "Send only the fields to change. `lines` and `wordNotes` are replaced whole.",
        params: idParams,
        body: updateReadingSessionBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateReadingSession(idOf(req), req.body as UpdateReadingSessionInput);
      if (!updated) return notFound(reply, "Reading session");
      return updated;
    },
  );

  app.delete(
    "/api/reading-sessions/:id",
    {
      schema: {
        tags: ["reading-sessions"],
        summary: "Delete a reading session",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteReadingSession(idOf(req));
      if (!deleted) return notFound(reply, "Reading session");
      return reply.code(204).send();
    },
  );
}
