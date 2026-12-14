import type { CreateDialogueInput, UpdateDialogueInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createDialogueJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createDialogue,
  deleteDialogue,
  getDialogue,
  listDialogues,
  updateDialogue,
} from "@/services/dialogues";

const createDialogueBody = describeProps(createDialogueJsonSchema, {
  title: "Name. Required.",
  language: "Target language, e.g. `Japanese`. Required.",
  date: "The day it happened, `YYYY-MM-DD`. Required. Lists sort by this, newest first.",
  script:
    "The script, one line per turn as `Speaker：line` (full-width `：` or `:`). The source of truth: lines are re-parsed from it on every write. Required.",
  lines:
    "Optional per-line annotations to keep: `{ id, speaker, text, translation?, hint?, reading?, readingError? }[]`. `speaker`/`text` are always re-derived from `script`; ids carry translations and hints across edits. New lines get furigana generated.",
  bookmarkId: "The bookmarks-app bookmark it was based on (e.g. the video or book), or null.",
  bookmarkTitle:
    "That bookmark's title, captured when picked (so display needs no bookmarks call).",
  bookmarkUrl: "That bookmark's URL, captured when picked.",
  section:
    "The bookmark section it focused on: `{ id, label, type: name|url|page|timestamp, startValue?, endValue? }`, or null.",
  selfSpeakers:
    "Extra speaker labels to show on the learner's side (right), besides `私` and `Me`.",
  countsTowardXp:
    "Earns XP only when true. Defaults to false: a dialogue copied from a textbook is sourced, not produced.",
  learningArea:
    "Learning area its XP feeds (Speaking, Listening, Reading, Writing, Grammar, Vocabulary); null means Speaking.",
});

const updateDialogueBody = updateBodyOf(createDialogueBody);

const docs = crudDocs(
  "Dialogue",
  entitySchema(
    "A dialogue: a multi-speaker script, parsed into lines with furigana, per-line translations and practice hints.",
    rowFields("Dialogue"),
    createDialogueBody,
  ),
);

/** CRUD routes for chat-transcript dialogues, mounted under `/api/dialogues`. */
export async function dialoguesRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/dialogues",
    {
      schema: {
        tags: ["dialogues"],
        summary: "List dialogues",
        description: "Newest first (by `date`, then creation).",
      },
      config: docs.list,
    },
    async () => listDialogues(),
  );

  app.get(
    "/api/dialogues/:id",
    {
      schema: {
        tags: ["dialogues"],
        summary: "One dialogue",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const dialogue = await getDialogue(idOf(req));
      if (!dialogue) return notFound(reply, "Dialogue");
      return dialogue;
    },
  );

  app.post(
    "/api/dialogues",
    {
      schema: {
        tags: ["dialogues"],
        summary: "Create a dialogue",
        body: createDialogueBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const created = await createDialogue(req.body as CreateDialogueInput);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/dialogues/:id",
    {
      schema: {
        tags: ["dialogues"],
        summary: "Update a dialogue (partial)",
        description:
          "Send only the fields to change. Sending `script` re-parses the lines, keeping translations and hints on lines that match.",
        params: idParams,
        body: updateDialogueBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateDialogue(idOf(req), req.body as UpdateDialogueInput);
      if (!updated) return notFound(reply, "Dialogue");
      return updated;
    },
  );

  app.delete(
    "/api/dialogues/:id",
    {
      schema: {
        tags: ["dialogues"],
        summary: "Delete a dialogue",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteDialogue(idOf(req));
      if (!deleted) return notFound(reply, "Dialogue");
      return reply.code(204).send();
    },
  );
}
