import type { SentenceFilters } from "@/services/sentences";
import type {
  CreateSentenceInput,
  SentenceAuthorship,
  SentenceImportInput,
  SentenceKind,
  SentenceSortState,
  ShadowableState,
  UpdateSentenceInput,
} from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import {
  SENTENCE_AUTHORSHIPS,
  SENTENCE_KINDS,
  SENTENCE_SORT_STATES,
  SHADOWABLE_STATES,
  createSentenceJsonSchema,
  sentenceImportJsonSchema,
  sentenceReadingJsonSchema,
} from "@sentence-bank/types";

import { idOf, notFound, sendMedia } from "@/routes/handlers";
import {
  crudDocs,
  describeProps,
  entitySchema,
  errorResponse,
  int,
  obj,
  validationError,
} from "@/routes/schemas/docs";
import { idParams } from "@/routes/schemas/params";
import {
  noMedia,
  sentenceFieldDescriptions,
  sentenceServerFields,
  vocabLinksSchema,
} from "@/routes/schemas/sentence-docs";
import { handleUpstreamError } from "@/routes/upstream-errors";
import {
  backfillFurigana,
  createSentence,
  createSentencesMany,
  deleteSentence,
  deleteSentenceImage,
  getSentence,
  getSentenceImage,
  getSentenceMedia,
  listSentences,
  regenerateSentenceFurigana,
  setSentenceImage,
  updateSentence,
} from "@/services/sentences";
import { getVocabForSentence, setVocabForSentence } from "@/services/vocab-links";

/** An inline context screenshot is capped well below a capture image — 15 MiB. */
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

const createSentenceBody = describeProps(createSentenceJsonSchema, sentenceFieldDescriptions);

const updateSentenceBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    ...createSentenceBody.properties,
    // A manual furigana override (clears/edits the generated reading).
    reading: {
      ...sentenceReadingJsonSchema,
      description:
        "Manual furigana override: `{ t, r }` tokens (text, reading or null). Null clears it.",
    },
  },
} as const;

const bulkSentencesBody = {
  type: "object",
  required: ["sentences"],
  additionalProperties: false,
  properties: {
    sentences: {
      type: "array",
      items: createSentenceBody,
      description: "Sentences to create, each shaped like the POST /api/sentences body.",
    },
  },
} as const;

const setVocabBody = {
  type: "object",
  required: ["vocabIds"],
  additionalProperties: false,
  properties: {
    vocabIds: {
      type: "array",
      description:
        "The complete set of vocab ids to link (replaces the current links; [] unlinks all).",
      items: {
        type: "string",
        format: "uuid",
      },
    },
  },
} as const;

const listQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    // One kind or a comma-separated set ("mine", "bank,practice"). Omitted = all kinds.
    kind: {
      type: "string",
      pattern: "^(bank|mine|practice)(,(bank|mine|practice))*$",
      description:
        "One kind or a comma-separated set, e.g. `mine` or `bank,practice`. Omit for all kinds.",
    },
    derivedFromId: {
      type: "string",
      format: "uuid",
      description: "Only sentences derived from this one.",
    },
    lessonId: {
      type: "string",
      format: "uuid",
      description: "Only sentences added from this tutor lesson.",
    },
    writingId: {
      type: "string",
      format: "uuid",
      description: "Only sentences promoted from this writing.",
    },
    captureId: {
      type: "string",
      format: "uuid",
      description: "Only sentences mined from this capture.",
    },
    needsCorrection: {
      type: "boolean",
      description: "Only sentences that do (true) or don't (false) still need correction.",
    },
    shadowable: {
      type: "string",
      enum: [...SHADOWABLE_STATES],
      description: "Only shadowable `yes`, `no` or `unset` (undecided).",
    },
    sortState: {
      type: "string",
      enum: [...SENTENCE_SORT_STATES],
      description: "Only sentences in this sorted state.",
    },
    authorship: {
      type: "string",
      enum: [...SENTENCE_AUTHORSHIPS, "unknown"],
      description:
        "Only sentences written by this author; `unknown` matches rows where nobody has said.",
    },
  },
} as const;

interface ListQuery {
  kind?: string;
  derivedFromId?: string;
  lessonId?: string;
  writingId?: string;
  captureId?: string;
  needsCorrection?: boolean;
  shadowable?: ShadowableState;
  sortState?: SentenceSortState;
  authorship?: SentenceAuthorship | "unknown";
}

/** Map the query string onto the service's filter shape. */
function toFilters(query: ListQuery): SentenceFilters {
  return {
    kinds: query.kind
      ?.split(",")
      .filter((k): k is SentenceKind => (SENTENCE_KINDS as readonly string[]).includes(k)),
    derivedFromId: query.derivedFromId,
    lessonId: query.lessonId,
    writingId: query.writingId,
    captureId: query.captureId,
    needsCorrection: query.needsCorrection,
    shadowable: query.shadowable,
    sortState: query.sortState,
    authorship: query.authorship,
  };
}

/** Map a pasted breakdown payload onto the create input (language defaults to Japanese). */
function importToCreateInput(input: SentenceImportInput): CreateSentenceInput {
  return {
    kind: "practice",
    text: input.text,
    language: input.language?.trim() || "Japanese",
    readingNote: input.readingNote ?? null,
    translation: input.translation ?? null,
    target: input.target ?? null,
    targetKind: input.targetKind ?? null,
    guess: input.guess ?? null,
    literal: input.literal ?? null,
    register: input.register ?? null,
    nuance: input.nuance ?? null,
    words: input.words ?? null,
    grammar: input.grammar ?? null,
  };
}

const sentenceSchema = entitySchema(
  "A sentence: one row for every kind (`bank`, `mine`, `practice`); facets that don't apply are null.",
  sentenceServerFields,
  updateSentenceBody,
);
const docs = crudDocs("Sentence", sentenceSchema);
const notFoundSentence = errorResponse("`Sentence not found`.");
const invalidId = errorResponse("The id is not a UUID.");

/** CRUD routes for the unified sentences table, mounted under `/api/sentences`. */
export async function sentenceRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/sentences",
    {
      schema: {
        tags: ["sentences"],
        summary: "List sentences",
        description:
          "Every kind unless `?kind=` narrows it; newest first. Combine the lineage and state filters freely.",
        querystring: listQuery,
      },
      config: docs.list,
    },
    async req => listSentences(toFilters(req.query as ListQuery)),
  );

  app.get(
    "/api/sentences/:id",
    {
      schema: {
        tags: ["sentences"],
        summary: "One sentence",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const sentence = await getSentence(idOf(req));
      if (!sentence) return notFound(reply, "Sentence");
      return sentence;
    },
  );

  app.get(
    "/api/sentences/:id/audio",
    {
      schema: {
        tags: ["sentences"],
        summary: "A sentence's audio clip (binary)",
        description: "Streams the stored audio with its own Content-Type. Check `hasAudio` first.",
        params: idParams,
      },
      config: {
        docResponses: {
          200: {
            description: "The audio file (binary).",
          },
          404: noMedia("audio"),
          503: errorResponse("Media storage is not configured."),
        },
      },
    },
    async (req, reply) => {
      try {
        const media = await getSentenceMedia(idOf(req), "audio");
        return sendMedia(reply, media, "No audio for this sentence");
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  // The image endpoint serves both image systems: the object-storage image (Migaku-imported) when
  // the row has a key, otherwise the inline screenshot from `sentence_images`.
  app.get(
    "/api/sentences/:id/image",
    {
      schema: {
        tags: ["sentences"],
        summary: "A sentence's image (binary)",
        description:
          "The object-storage image (Migaku imports) when there is one, else the uploaded screenshot. Check `hasImage` first.",
        params: idParams,
      },
      config: {
        docResponses: {
          200: {
            description: "The image file (binary).",
          },
          404: noMedia("image"),
          503: errorResponse("Media storage is not configured."),
        },
      },
    },
    async (req, reply) => {
      try {
        const img = await getSentenceImage(idOf(req));
        if (!img)
          return reply.code(404).send({
            message: "No image for this sentence",
          });
        reply.header("Content-Type", img.mime ?? "application/octet-stream");
        reply.header("Cache-Control", "private, max-age=86400");
        return reply.send(img.image);
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  // Upload (or replace) an inline context screenshot. Multipart; the field is named `file`.
  app.post(
    "/api/sentences/:id/image",
    {
      schema: {
        tags: ["sentences"],
        summary: "Upload a context screenshot for a sentence",
        description:
          "multipart/form-data with the image in a field named `file` (15 MB max). Replaces any earlier screenshot.",
        params: idParams,
        consumes: ["multipart/form-data"],
      },
      config: {
        docResponses: {
          200: {
            ...sentenceSchema,
            description: "Stored. The sentence, now with `hasImage: true`.",
          },
          400: errorResponse("`Expected an image upload`."),
          404: notFoundSentence,
          413: errorResponse("`The image is too large to upload`."),
        },
      },
    },
    async (req, reply) => {
      const file = await req.file({
        limits: {
          fileSize: MAX_IMAGE_BYTES,
        },
      });
      if (!file)
        return reply.code(400).send({
          message: "Expected an image upload",
        });
      const buffer = await file.toBuffer();
      if (file.file.truncated)
        return reply.code(413).send({
          message: "The image is too large to upload",
        });
      const stored = await setSentenceImage(
        idOf(req),
        buffer,
        file.mimetype || "application/octet-stream",
      );
      if (!stored) return notFound(reply, "Sentence");
      // Return the sentence (now `hasImage: true`) so the client can refresh its cache.
      return getSentence(idOf(req));
    },
  );

  app.delete(
    "/api/sentences/:id/image",
    {
      schema: {
        tags: ["sentences"],
        summary: "Remove a sentence's screenshot",
        params: idParams,
      },
      config: {
        docResponses: {
          204: {
            description: "Removed. No body.",
            type: "null",
          },
          400: invalidId,
          404: noMedia("screenshot"),
        },
      },
    },
    async (req, reply) => {
      const deleted = await deleteSentenceImage(idOf(req));
      if (!deleted)
        return reply.code(404).send({
          message: "No screenshot for this sentence",
        });
      return reply.code(204).send();
    },
  );

  app.post(
    "/api/sentences",
    {
      schema: {
        tags: ["sentences"],
        summary: "Create a sentence",
        description:
          "Furigana is generated on save. Defaults: `kind: bank`; `needsCorrection` false for bank, true otherwise.",
        body: createSentenceBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateSentenceInput;
      const sentence = await createSentence(input);
      return reply.code(201).send(sentence);
    },
  );

  app.post(
    "/api/sentences/bulk",
    {
      schema: {
        tags: ["sentences"],
        summary: "Create many sentences",
        body: bulkSentencesBody,
      },
      config: {
        docResponses: {
          201: {
            type: "array",
            description: "Created, in input order.",
            items: sentenceSchema,
          },
          400: validationError,
        },
      },
    },
    async (req, reply) => {
      const { sentences: inputs } = req.body as { sentences: CreateSentenceInput[] };
      const created = await createSentencesMany(inputs);
      return reply.code(201).send(created);
    },
  );

  // Paste an AI's sentence breakdown as JSON → one practice-kind sentence (Zod-derived body schema).
  app.post(
    "/api/sentences/import",
    {
      schema: {
        tags: ["sentences"],
        summary: "Import a pasted sentence breakdown as a practice card",
        description:
          "The JSON an AI emits when breaking down one sentence. Creates one `practice` sentence; `language` defaults to Japanese.",
        body: sentenceImportJsonSchema,
      },
      config: {
        docResponses: {
          201: {
            ...sentenceSchema,
            description: "Created. The new practice-kind sentence.",
          },
          400: validationError,
        },
      },
    },
    async (req, reply) => {
      const created = await createSentence(importToCreateInput(req.body as SentenceImportInput));
      return reply.code(201).send(created);
    },
  );

  app.post(
    "/api/sentences/furigana/backfill",
    {
      schema: {
        tags: ["sentences"],
        summary: "Generate furigana for every sentence missing it",
        description:
          "Maintenance. Fills `reading` on rows where it is null and records failures in `readingError`.",
      },
      config: {
        docResponses: {
          200: obj("What the backfill did.", {
            updated: int("Sentences that got furigana."),
            errors: int("Sentences whose generation failed."),
          }),
        },
      },
    },
    async () => backfillFurigana(),
  );

  app.post(
    "/api/sentences/:id/furigana",
    {
      schema: {
        tags: ["sentences"],
        summary: "Regenerate one sentence's furigana",
        description: "Discards a manual override and regenerates from `text`.",
        params: idParams,
      },
      config: {
        docResponses: {
          200: {
            ...sentenceSchema,
            description: "The sentence with fresh furigana.",
          },
          400: invalidId,
          404: notFoundSentence,
        },
      },
    },
    async (req, reply) => {
      const sentence = await regenerateSentenceFurigana(idOf(req));
      if (!sentence) return notFound(reply, "Sentence");
      return sentence;
    },
  );

  app.get(
    "/api/sentences/:id/vocab",
    {
      schema: {
        tags: ["sentences"],
        summary: "The vocab items linked to a sentence",
        params: idParams,
      },
      config: {
        docResponses: {
          200: vocabLinksSchema,
          400: invalidId,
        },
      },
    },
    async req => {
      return getVocabForSentence(idOf(req));
    },
  );

  app.put(
    "/api/sentences/:id/vocab",
    {
      schema: {
        tags: ["sentences"],
        summary: "Replace the vocab linked to a sentence",
        params: idParams,
        body: setVocabBody,
      },
      config: {
        docResponses: {
          200: vocabLinksSchema,
          400: validationError,
          404: notFoundSentence,
        },
      },
    },
    async (req, reply) => {
      const { vocabIds } = req.body as { vocabIds: string[] };
      const linked = await setVocabForSentence(idOf(req), vocabIds);
      if (!linked) return notFound(reply, "Sentence");
      return linked;
    },
  );

  app.patch(
    "/api/sentences/:id",
    {
      schema: {
        tags: ["sentences"],
        summary: "Update a sentence (partial)",
        description:
          "Send only the fields to change. Arrays are replaced whole. Changing `text` regenerates furigana unless `reading` is sent.",
        params: idParams,
        body: updateSentenceBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const sentence = await updateSentence(idOf(req), req.body as UpdateSentenceInput);
      if (!sentence) return notFound(reply, "Sentence");
      return sentence;
    },
  );

  app.delete(
    "/api/sentences/:id",
    {
      schema: {
        tags: ["sentences"],
        summary: "Delete a sentence",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteSentence(idOf(req));
      if (!deleted) return notFound(reply, "Sentence");
      return reply.code(204).send();
    },
  );
}
