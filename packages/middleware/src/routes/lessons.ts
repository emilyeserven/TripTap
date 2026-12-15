import type { CreateLessonInput, UpdateLessonInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createLessonJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import {
  crudDocs,
  describeProps,
  entitySchema,
  rowFields,
  sessionXpDescriptions,
} from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createLesson,
  deleteLesson,
  getLesson,
  listLessons,
  updateLesson,
} from "@/services/lessons";

const listQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    tutorId: {
      type: "string",
      format: "uuid",
      description: "Only lessons with this tutor.",
    },
  },
} as const;

const createLessonBody = describeProps(createLessonJsonSchema, {
  date: "The day the lesson took place, `YYYY-MM-DD`. Required.",
  language: "Target language. Defaults to `Japanese`.",
  title: "Optional title; the app falls back to a date-based label.",
  tutorId: "The tutor who ran it (GET /api/tutors), or null.",
  notes: "General free-text notes (Markdown), or null.",
  listeningNotes:
    "Notes logged while listening: `{ id, text, context? }` each. `id` is client-generated; `context` is " +
    "untranslated English kept out of kana conversion.",
  wordNotes:
    "Words noted during the lesson: `{ id, word, reading, meaning, notes, status: shaky|unknown, flashcard, " +
    "flashcardMadeAt? }`. Every text field may be null.",
  answerSheetIds: "Ids of attempts (answer sheets) worked through in the lesson.",
  homework:
    "Homework set in the lesson, in order: `{ id, title, notes?, resources?: [{ resourceId, sectionIds[] }], " +
    "done? }`. `id` is client-generated; `resources` assigns the item to Library resources (bookmark ids, " +
    "Textbooks & Worksheets channel), each narrowed to some of its sections (empty `sectionIds` = the whole " +
    "resource). Items with a blank title are dropped. Sending `homework` replaces the whole list.",
  durationMinutes: "How long the session ran, in minutes; earns per-minute XP. 0 when unset.",
  ...sessionXpDescriptions,
});

const updateLessonBody = updateBodyOf(createLessonBody);

const docs = crudDocs(
  "Lesson",
  entitySchema("A tutoring lesson record.", rowFields("Lesson"), createLessonBody),
);

/** CRUD routes for lessons (tutoring sessions), mounted under `/api/lessons`. */
export async function lessonRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/lessons",
    {
      schema: {
        tags: ["lessons"],
        summary: "List tutor lessons",
        description: "Newest first. Filter with `?tutorId=`.",
        querystring: listQuery,
      },
      config: docs.list,
    },
    async req => {
      const { tutorId } = req.query as { tutorId?: string };
      return listLessons(tutorId);
    },
  );

  app.get(
    "/api/lessons/:id",
    {
      schema: {
        tags: ["lessons"],
        summary: "One tutor lesson",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const lesson = await getLesson(idOf(req));
      if (!lesson) return notFound(reply, "Lesson");
      return lesson;
    },
  );

  app.post(
    "/api/lessons",
    {
      schema: {
        tags: ["lessons"],
        summary: "Record a tutor lesson",
        body: createLessonBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateLessonInput;
      const created = await createLesson(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/lessons/:id",
    {
      schema: {
        tags: ["lessons"],
        summary: "Update a tutor lesson (partial)",
        description: "Arrays (`listeningNotes`, `wordNotes`, `answerSheetIds`) are replaced whole.",
        params: idParams,
        body: updateLessonBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateLesson(idOf(req), req.body as UpdateLessonInput);
      if (!updated) return notFound(reply, "Lesson");
      return updated;
    },
  );

  app.delete(
    "/api/lessons/:id",
    {
      schema: {
        tags: ["lessons"],
        summary: "Delete a tutor lesson",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteLesson(idOf(req));
      if (!deleted) return notFound(reply, "Lesson");
      return reply.code(204).send();
    },
  );
}
