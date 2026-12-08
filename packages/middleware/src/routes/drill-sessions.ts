import type { CreateDrillSessionInput, UpdateDrillSessionInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createDrillSessionJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createDrillSession,
  deleteDrillSession,
  getDrillSession,
  listDrillSessions,
  updateDrillSession,
} from "@/services/drill-sessions";

const createSessionBody = describeProps(createDrillSessionJsonSchema, {
  date: "The day it happened, `YYYY-MM-DD`. Required. Lists sort by this, newest first.",
  title: "Optional name.",
  notes: "Free notes.",
  mistakes:
    "What went wrong: `{ id, question?, cue?, prompt (the wrong answer given), correctAnswer?, reflection?, reasons: [{ categoryId, subcategoryId?, reasonId? }] }[]`. Reason ids come from GET /api/drill-reason-categories; a stale id shows as a deleted reason. Replaced whole on PATCH.",
  questions: "Questions attempted. XP is per question, at a rate set by `type`. Defaults to 0.",
  type: "`multiple-choice` or `fill-in-the-blank` (worth more XP per question). Null scores as fill-in-the-blank. Log a mixed session as two.",
  learningArea:
    "Learning area its XP feeds (Speaking, Listening, Reading, Writing, Grammar, Vocabulary); null means Grammar.",
  bookmarkId: "The bookmarks-app bookmark it was based on (e.g. the video or book), or null.",
  bookmarkTitle:
    "That bookmark's title, captured when picked (so display needs no bookmarks call).",
  bookmarkUrl: "That bookmark's URL, captured when picked.",
  section:
    "The bookmark section it focused on: `{ id, label, type: name|url|page|timestamp, startValue?, endValue? }`, or null.",
});

const updateSessionBody = updateBodyOf(createSessionBody);

const docs = crudDocs(
  "Drill session",
  entitySchema(
    "A Drill Log session: mistakes logged from a drill done elsewhere (tutor, Renshuu, textbook), tagged with mistake reasons.",
    rowFields("Drill session"),
    createSessionBody,
  ),
);

/** CRUD routes for Drill Buddy sessions (mistake logs), mounted under `/api/drill-sessions`. */
export async function drillSessionRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/drill-sessions",
    {
      schema: {
        tags: ["drill-sessions"],
        summary: "List drill sessions",
        description: "Newest first (by `date`, then creation).",
      },
      config: docs.list,
    },
    async () => listDrillSessions(),
  );

  app.get(
    "/api/drill-sessions/:id",
    {
      schema: {
        tags: ["drill-sessions"],
        summary: "One drill session",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const session = await getDrillSession(idOf(req));
      if (!session) return notFound(reply, "Drill session");
      return session;
    },
  );

  app.post(
    "/api/drill-sessions",
    {
      schema: {
        tags: ["drill-sessions"],
        summary: "Create a drill session",
        body: createSessionBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateDrillSessionInput;
      const created = await createDrillSession(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/drill-sessions/:id",
    {
      schema: {
        tags: ["drill-sessions"],
        summary: "Update a drill session (partial)",
        description: "Send only the fields to change. `mistakes` is replaced whole.",
        params: idParams,
        body: updateSessionBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateDrillSession(idOf(req), req.body as UpdateDrillSessionInput);
      if (!updated) return notFound(reply, "Drill session");
      return updated;
    },
  );

  app.delete(
    "/api/drill-sessions/:id",
    {
      schema: {
        tags: ["drill-sessions"],
        summary: "Delete a drill session",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteDrillSession(idOf(req));
      if (!deleted) return notFound(reply, "Drill session");
      return reply.code(204).send();
    },
  );
}
