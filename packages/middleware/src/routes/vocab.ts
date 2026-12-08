import type { CreateVocabInput, UpdateVocabInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createVocabJsonSchema, isBlockedWord } from "@sentence-bank/types";

import { idOf, notFound, sendMedia } from "@/routes/handlers";
import { describeProps } from "@/routes/schemas/docs";
import { vocabDocs as docs } from "@/routes/schemas/lookup-docs";
import { idParams } from "@/routes/schemas/params";
import { vocabFieldDescriptions } from "@/routes/schemas/vocab-docs";
import { handleUpstreamError } from "@/routes/upstream-errors";
import {
  createVocab,
  createVocabMany,
  deleteVocab,
  getSentencesForVocab,
  getVocabMedia,
  listVocab,
  updateVocab,
} from "@/services/vocab";
import { listBlocklist, withoutBlocked } from "@/services/vocab-queue";

const createVocabBody = describeProps(createVocabJsonSchema, vocabFieldDescriptions);

const bulkVocabBody = {
  type: "object",
  required: ["vocab"],
  additionalProperties: false,
  properties: {
    vocab: {
      type: "array",
      items: createVocabBody,
      description: "Items to create, each shaped like the POST /api/vocab body.",
    },
  },
} as const;

const updateVocabBody = {
  type: "object",
  additionalProperties: false,
  properties: createVocabBody.properties,
} as const;

/** CRUD routes for the standalone vocab bank, mounted under `/api/vocab`. */
export async function vocabRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/vocab",
    {
      schema: {
        tags: ["vocab"],
        summary: "List vocab items",
        description:
          "Every item in every queue state, newest first. The Renshuu queue: `queueState` says where a word stands; filter client-side.",
      },
      config: docs.list,
    },
    async () => listVocab(),
  );

  for (const which of ["audio", "image"] as const) {
    app.get(
      `/api/vocab/:id/${which}`,
      {
        schema: {
          tags: ["vocab"],
          summary: `A vocab item's ${which} (binary)`,
          description: `Streams the stored ${which} with its own Content-Type. Check \`has${which === "audio" ? "Audio" : "Image"}\` first.`,
          params: idParams,
        },
        config: docs.media(which),
      },
      async (req, reply) => {
        try {
          const media = await getVocabMedia(idOf(req), which);
          return sendMedia(reply, media, `No ${which} for this vocab item`);
        } catch (err) {
          return handleUpstreamError(err, reply);
        }
      },
    );
  }

  app.post(
    "/api/vocab",
    {
      schema: {
        tags: ["vocab"],
        summary: "Create a vocab item",
        description:
          "Prefer POST /api/vocab/offer, which also skips duplicates. A blocklisted word is refused (409): lift the block first.",
        body: createVocabBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateVocabInput;
      // An ejected word stays ejected: adding it by hand means lifting the block first.
      if (isBlockedWord(await listBlocklist(), input)) {
        return reply.code(409).send({
          message: `"${input.term}" is on your vocabulary blocklist. Remove it from the blocklist to add it.`,
        });
      }
      const created = await createVocab(input);
      return reply.code(201).send(created);
    },
  );

  app.post(
    "/api/vocab/bulk",
    {
      schema: {
        tags: ["vocab"],
        summary: "Create several vocab items",
        description:
          "Blocklisted words are dropped silently (no error). Duplicates are not checked; use POST /api/vocab/offer for that.",
        body: bulkVocabBody,
      },
      config: docs.bulk,
    },
    async (req, reply) => {
      const { vocab: inputs } = req.body as { vocab: CreateVocabInput[] };
      // Blocklisted words are dropped silently, so a capture or import can't re-queue an ejected word.
      const created = await createVocabMany(await withoutBlocked(inputs));
      return reply.code(201).send(created);
    },
  );

  app.get(
    "/api/vocab/:id/sentences",
    {
      schema: {
        tags: ["vocab"],
        summary: "Sentences linked to a vocab item",
        params: idParams,
      },
      config: docs.sentences,
    },
    async req => {
      return getSentencesForVocab(idOf(req));
    },
  );

  app.patch(
    "/api/vocab/:id",
    {
      schema: {
        tags: ["vocab"],
        summary: "Update a vocab item (partial)",
        description:
          "Edits the word's own fields. Queue moves have their own routes (mark-added, eject, restore, renshuu-status).",
        params: idParams,
        body: updateVocabBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateVocab(idOf(req), req.body as UpdateVocabInput);
      if (!updated) return notFound(reply, "Vocab");
      return updated;
    },
  );

  app.delete(
    "/api/vocab/:id",
    {
      schema: {
        tags: ["vocab"],
        summary: "Delete a vocab item",
        description:
          "Deletes the row and its media. To keep a word from coming back, eject it instead (POST /api/vocab/{id}/eject).",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteVocab(idOf(req));
      if (!deleted) return notFound(reply, "Vocab");
      return reply.code(204).send();
    },
  );
}
