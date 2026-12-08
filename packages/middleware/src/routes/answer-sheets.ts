import type { CreateAnswerSheetInput, UpdateAnswerSheetInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createAnswerSheetJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createAnswerSheet,
  deleteAnswerSheet,
  getAnswerSheet,
  listAnswerSheets,
  updateAnswerSheet,
} from "@/services/answer-sheets";

const listQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    questionSheetId: {
      type: "string",
      format: "uuid",
      description: "Only attempts at this exercise.",
    },
  },
} as const;

const createAnswerSheetBody = describeProps(createAnswerSheetJsonSchema, {
  questionSheetId: "The exercise (question sheet) this attempts. Required.",
  title: "Title, usually the exercise's; or null.",
  date: "The day the attempt is assigned to (ISO), or null. A complete attempt dated on or before the exercise's due date meets it.",
  entries:
    "One entry per answered slot: `{ slotId, value, correct?, correction?, reasoning?, intendedMeaning?, " +
    "actualMeaning?, marks? }`. `slotId` comes from the exercise's questions/parts or grid.",
  hiddenPartIds: "Question parts hidden for this attempt (excluded from scoring), or null.",
});

const updateAnswerSheetBody = updateBodyOf(createAnswerSheetBody);

const docs = crudDocs(
  "Attempt",
  entitySchema(
    "An attempt (answer sheet): one dated, filled-in go at an exercise, with corrections.",
    rowFields("Attempt"),
    createAnswerSheetBody,
  ),
);

/** CRUD routes for answer sheets (filled-in attempts at a question sheet), mounted under `/api/answer-sheets`. */
export async function answerSheetRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/answer-sheets",
    {
      schema: {
        tags: ["answer-sheets"],
        summary: "List attempts (answer sheets)",
        description: "Filter with `?questionSheetId=`.",
        querystring: listQuery,
      },
      config: docs.list,
    },
    async req => {
      const { questionSheetId } = req.query as { questionSheetId?: string };
      return listAnswerSheets({
        questionSheetId,
      });
    },
  );

  app.get(
    "/api/answer-sheets/:id",
    {
      schema: {
        tags: ["answer-sheets"],
        summary: "One attempt (answer sheet)",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const sheet = await getAnswerSheet(idOf(req));
      if (!sheet) return notFound(reply, "Answer sheet");
      return sheet;
    },
  );

  app.post(
    "/api/answer-sheets",
    {
      schema: {
        tags: ["answer-sheets"],
        summary: "Start an attempt at an exercise",
        description:
          "To answer an exercise slot (including the Question of the day), prefer POST /api/study/answer, which finds or starts the working attempt itself.",
        body: createAnswerSheetBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateAnswerSheetInput;
      const created = await createAnswerSheet(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/answer-sheets/:id",
    {
      schema: {
        tags: ["answer-sheets"],
        summary: "Update an attempt (partial)",
        description: "`entries` is replaced whole: send every entry, not just the changed one.",
        params: idParams,
        body: updateAnswerSheetBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateAnswerSheet(idOf(req), req.body as UpdateAnswerSheetInput);
      if (!updated) return notFound(reply, "Answer sheet");
      return updated;
    },
  );

  app.delete(
    "/api/answer-sheets/:id",
    {
      schema: {
        tags: ["answer-sheets"],
        summary: "Delete an attempt",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteAnswerSheet(idOf(req));
      if (!deleted) return notFound(reply, "Answer sheet");
      return reply.code(204).send();
    },
  );
}
