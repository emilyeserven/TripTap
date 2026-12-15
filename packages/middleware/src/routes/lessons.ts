import type { CreateLessonInput, LessonImportInput, UpdateLessonInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createLessonJsonSchema, lessonImportJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import {
  arr,
  bool,
  crudDocs,
  describeProps,
  entitySchema,
  errorResponse,
  int,
  obj,
  rowFields,
  sessionXpDescriptions,
} from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import { applyLessonImport } from "@/services/lesson-import";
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

const importBody = describeProps(
  lessonImportJsonSchema as { properties: Record<string, unknown> },
  {
    title: "A title for the lesson; applied only when the lesson has none.",
    words:
      "Flagged words to add: `{ word, reading?, meaning?, notes?, status?: shaky|unknown (default unknown), " +
      "queue? }`. `queue: true` also offers the word to the Renshuu vocab queue (blocklist and duplicates skipped).",
    homework:
      "Homework items to add to the lesson: `{ title, notes? }`, not done and with no resources (assign those " +
      "on the edit page). Items whose title the lesson already has are skipped.",
    sentences:
      "My Sentences to create, linked to the lesson: `{ text, translation?, correction?, explanation?, " +
      "actualMeaning? }`. Without a correction the sentence is flagged as needing one.",
    grammar:
      "Grammar points to create with status `new` (they go through the condensing review): " +
      "`{ title, nuance?, summary?, examples?: [{ jp, en }] }`.",
  },
);

const strings = (description: string) =>
  arr(description, {
    type: "string",
  });

const importDocs = {
  docResponses: {
    200: obj("What was written and what was skipped as a duplicate.", {
      titleSet: bool("Whether the lesson's title was set."),
      wordNotesAdded: int("Flagged words added."),
      wordNotesSkipped: strings("Words the lesson already flags."),
      homeworkAdded: int("Homework items added."),
      homeworkSkipped: strings("Homework titles the lesson already has."),
      vocabQueued: int("Words queued for Renshuu."),
      vocabSkipped: strings("Words the queue skipped (blocked, or already queued/known)."),
      sentenceIds: strings("Ids of the My Sentences created."),
      sentencesSkipped: strings("Sentences the lesson already has."),
      grammarPointIds: strings("Ids of the grammar points created."),
      grammarSkipped: strings("Grammar titles that already exist (same title + nuance)."),
    }),
    400: errorResponse("The body doesn't match the import contract."),
    404: errorResponse("No lesson with this id."),
  },
};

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

  app.post(
    "/api/lessons/:id/import",
    {
      schema: {
        tags: ["lessons"],
        summary: "Import structured data from a lesson's notes",
        description:
          "Writes what an LLM extracted from the lesson's raw notes (the prompt is built on the lesson page) " +
          "after the learner reviewed it: flagged words, queued vocab, homework, My Sentences and `new` grammar points. Items that " +
          "already exist are skipped and listed in the response. Not one transaction: a retry skips what was written.",
        params: idParams,
        body: importBody,
      },
      config: importDocs,
    },
    async (req, reply) => {
      const result = await applyLessonImport(idOf(req), req.body as LessonImportInput);
      if (!result) return notFound(reply, "Lesson");
      return result;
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
