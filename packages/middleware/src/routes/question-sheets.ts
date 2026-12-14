import type { CreateQuestionSheetInput, UpdateQuestionSheetInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { LEARNING_AREAS, bookmarkSectionRefJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import {
  crudDocs,
  describeProps,
  entitySchema,
  errorResponse,
  rowFields,
} from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import { termsSchema } from "@/routes/schemas/terms";
import {
  createQuestionSheet,
  deleteQuestionSheet,
  getQuestionSheet,
  listQuestionSheets,
  updateQuestionSheet,
} from "@/services/question-sheets";

/**
 * A question-sheet part, defined as a shared schema so it can reference itself: parts nest recursively
 * (a part may carry its own `parts`). Registered on the Fastify instance via {@link app.addSchema} so
 * the `$ref` below resolves at route-registration time.
 *
 * **This route is deliberately the one body still written by hand** while every other entity derives
 * its body from a Zod schema in `@sentence-bank/types`. `z.toJSONSchema` does express the recursion,
 * but as a machine-named `definitions` entry (`__schema0`) that the body carries alongside its
 * properties — and `updateBodyOf` builds the PATCH body by spreading `properties` alone, so the
 * `$ref` would arrive with nothing to resolve against. Converting this one means teaching
 * `updateBodyOf` to carry `definitions` and pinning a stable ref name; until that is worth doing, the
 * hand-written pair stays, and `CreateQuestionSheetInput` stays hand-written to match it.
 */
const partSchema = {
  $id: "questionSheetPart",
  type: "object",
  additionalProperties: false,
  required: ["id", "label"],
  properties: {
    id: {
      type: "string",
    },
    label: {
      type: "string",
    },
    // The part's actual question text (or a heading part's instructions), so it reads without the book.
    text: {
      type: "string",
    },
    parts: {
      type: "array",
      items: {
        $ref: "questionSheetPart",
      },
    },
  },
} as const;

const questionsSchema = {
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["id", "prompt"],
    properties: {
      id: {
        type: "string",
      },
      prompt: {
        type: "string",
      },
      parts: {
        type: "array",
        items: {
          $ref: "questionSheetPart",
        },
      },
      // How the question's answer slot(s) are entered; "boolean"/"choice" render a button group.
      answerType: {
        type: "string",
        enum: ["text", "boolean", "choice"],
      },
      // The button-group options when answerType === "choice".
      choices: {
        type: "array",
        items: {
          type: "string",
        },
      },
    },
  },
} as const;

const gridSchema = {
  type: ["object", "null"],
  additionalProperties: false,
  required: ["columns", "rows"],
  properties: {
    columns: {
      type: "array",
      items: {
        type: "string",
      },
    },
    rows: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "label"],
        properties: {
          id: {
            type: "string",
          },
          label: {
            type: "string",
          },
        },
      },
    },
  },
} as const;

/** A reference to one section of a bookmark (denormalized). Shared item shape across surfaces. */

const createQuestionSheetBodyBase = {
  type: "object",
  required: ["title", "layout"],
  additionalProperties: false,
  properties: {
    title: {
      type: "string",
      minLength: 1,
    },
    layout: {
      type: "string",
      enum: ["list", "grid"],
    },
    notes: {
      type: ["string", "null"],
    },
    page: {
      type: ["string", "null"],
    },
    bookmarkId: {
      type: ["string", "null"],
    },
    bookmarkTitle: {
      type: ["string", "null"],
    },
    bookmarkUrl: {
      type: ["string", "null"],
    },
    sections: {
      type: ["array", "null"],
      items: bookmarkSectionRefJsonSchema,
    },
    dueDate: {
      type: ["string", "null"],
    },
    firstQuestionNumber: {
      type: "integer",
      minimum: 1,
    },
    learningAreas: {
      type: ["array", "null"],
      items: {
        type: "string",
        enum: LEARNING_AREAS,
      },
    },
    grammarTerms: {
      ...termsSchema,
    },
    dailyQuestionEnabled: {
      type: "boolean",
    },
    questions: questionsSchema,
    grid: gridSchema,
  },
} as const;

const createQuestionSheetBody = describeProps(createQuestionSheetBodyBase, {
  title: "Exercise title, e.g. `Genki I L5 Workbook p.42`. Required.",
  layout:
    "`list` (numbered questions, each with optional nested parts) or `grid` (rows × columns of slots). Required.",
  notes: "Free-text notes, or null.",
  page: "Page reference in the book, or null.",
  bookmarkId: "The Textbooks & Worksheets bookmark it comes from, or null.",
  bookmarkTitle: "That bookmark's title (denormalized), or null.",
  bookmarkUrl: "That bookmark's URL (denormalized), or null.",
  sections: "Bookmark sections the exercise covers, or null.",
  dueDate:
    "Due date (`YYYY-MM-DD` or ISO), or null. Due exercises surface on Today and in daily-options.",
  firstQuestionNumber: "Number of the first question (default 1), so numbering matches the book.",
  learningAreas: "Learning areas it trains, or null.",
  grammarTerms: "Grammar-channel tags; the exercise then shows on the matching grammar note.",
  dailyQuestionEnabled: "When true, its questions can be served as the Question of the day.",
  questions:
    "`list` layout: the questions. Each `{ id, prompt, parts?, answerType?: text|boolean|choice, choices? }`; " +
    "parts nest (`{ id, label, text?, parts? }`) and each leaf is an answer slot.",
  grid: "`grid` layout: `{ columns: string[], rows: { id, label }[] }`, or null. Each row × column is an answer slot.",
});

const updateQuestionSheetBody = updateBodyOf(createQuestionSheetBody);

const docs = crudDocs(
  "Exercise",
  entitySchema(
    "An exercise (question sheet): a reusable textbook/worksheet exercise definition.",
    rowFields("Exercise"),
    createQuestionSheetBody,
  ),
);

/** CRUD routes for question sheets (reusable exercise templates), mounted under `/api/question-sheets`. */
export async function questionSheetRoutes(app: FastifyInstance): Promise<void> {
  app.addSchema(partSchema);

  app.get(
    "/api/question-sheets",
    {
      schema: {
        tags: ["question-sheets"],
        summary: "List exercises (question sheets)",
      },
      config: docs.list,
    },
    async () => listQuestionSheets(),
  );

  app.get(
    "/api/question-sheets/:id",
    {
      schema: {
        tags: ["question-sheets"],
        summary: "One exercise (question sheet)",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const sheet = await getQuestionSheet(idOf(req));
      if (!sheet) return notFound(reply, "Question sheet");
      return sheet;
    },
  );

  app.post(
    "/api/question-sheets",
    {
      schema: {
        tags: ["question-sheets"],
        summary: "Create an exercise (question sheet)",
        body: createQuestionSheetBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateQuestionSheetInput;
      const created = await createQuestionSheet(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/question-sheets/:id",
    {
      schema: {
        tags: ["question-sheets"],
        summary: "Update an exercise (partial)",
        description: "Arrays and `grid` are replaced whole, so send the full list.",
        params: idParams,
        body: updateQuestionSheetBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateQuestionSheet(idOf(req), req.body as UpdateQuestionSheetInput);
      if (!updated) return notFound(reply, "Question sheet");
      return updated;
    },
  );

  app.delete(
    "/api/question-sheets/:id",
    {
      schema: {
        tags: ["question-sheets"],
        summary: "Delete an exercise",
        params: idParams,
      },
      config: {
        docResponses: {
          ...docs.remove.docResponses,
          500: errorResponse(
            "The exercise still has attempts (answer sheets): the database refuses the delete. Delete or move those first.",
          ),
        },
      },
    },
    async (req, reply) => {
      const deleted = await deleteQuestionSheet(idOf(req));
      if (!deleted) return notFound(reply, "Question sheet");
      return reply.code(204).send();
    },
  );
}
