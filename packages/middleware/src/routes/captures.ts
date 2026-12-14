import type { UpdateCaptureInput } from "@/services/captures";
import type { CreateCaptureInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { Jimp } from "jimp";

import { idOf, notFound } from "@/routes/handlers";
import { captureDocs as docs } from "@/routes/schemas/content-docs";
import { idParams } from "@/routes/schemas/params";
import {
  createCapture,
  deleteCapture,
  getCapture,
  getCaptureImage,
  listCaptures,
  updateCapture,
} from "@/services/captures";
import { listSentencesByCapture, reorderCaptureSentences } from "@/services/sentences";
import { listVocabByCapture } from "@/services/vocab";

/** Read pixel dimensions from an image buffer; returns nulls for undecodable input (e.g. HEIC). */
async function readImageMeta(
  buffer: Buffer,
): Promise<{ width: number | null; height: number | null }> {
  try {
    const image = await Jimp.read(buffer);
    return {
      width: image.width,
      height: image.height,
    };
  } catch {
    return {
      width: null,
      height: null,
    };
  }
}

function isValidPayload(input: CreateCaptureInput): boolean {
  return (
    typeof input.text === "string" &&
    input.text.trim().length > 0 &&
    Array.isArray(input.blocks) &&
    Array.isArray(input.engines)
  );
}

/**
 * Capture routes, mounted under `/api/captures`. A capture is created via `multipart/form-data`
 * with a JSON `payload` field (the OCR result + metadata) and an optional `file` field (the image).
 * The image is served from a dedicated endpoint so list/detail JSON never carries binary blobs.
 */
export async function captureRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/captures",
    {
      schema: {
        tags: ["captures"],
        summary: "List captures",
        description: "Newest first, as summaries.",
      },
      config: docs.list,
    },
    async () => listCaptures(),
  );

  app.get(
    "/api/captures/:id",
    {
      schema: {
        tags: ["captures"],
        summary: "One capture",
        description: "Includes the OCR blocks and the workbench cleanup.",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const capture = await getCapture(idOf(req));
      if (!capture) return notFound(reply, "Capture");
      return capture;
    },
  );

  app.get(
    "/api/captures/:id/sentences",
    {
      schema: {
        tags: ["captures"],
        summary: "Sentences mined from a capture",
        description: "In manual order (sortOrder, then creation). Empty for an unknown id.",
        params: idParams,
      },
      config: docs.sentences,
    },
    async req => {
      return listSentencesByCapture(idOf(req));
    },
  );

  app.put(
    "/api/captures/:id/sentences/order",
    {
      schema: {
        tags: ["captures"],
        summary: "Reorder a capture's sentences",
        params: idParams,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["sentenceIds"],
          properties: {
            sentenceIds: {
              type: "array",
              description:
                "The capture's sentence ids in the new order; each gets its index as sortOrder. Ids " +
                "from another capture are ignored, and ids left out keep their old position.",
              items: {
                type: "string",
                format: "uuid",
              },
            },
          },
        },
      },
      config: docs.reorder,
    },
    async (req, reply) => {
      if (!(await getCapture(idOf(req)))) return notFound(reply, "Capture");
      const { sentenceIds } = req.body as { sentenceIds: string[] };
      return reorderCaptureSentences(idOf(req), sentenceIds);
    },
  );

  app.get(
    "/api/captures/:id/vocab",
    {
      schema: {
        tags: ["captures"],
        summary: "Vocab mined from a capture",
        params: idParams,
      },
      config: docs.vocab,
    },
    async req => {
      return listVocabByCapture(idOf(req));
    },
  );

  app.get(
    "/api/captures/:id/image",
    {
      schema: {
        tags: ["captures"],
        summary: "A capture's image (binary)",
        description: "Check `hasImage` first.",
        params: idParams,
      },
      config: docs.image,
    },
    async (req, reply) => {
      const img = await getCaptureImage(idOf(req));
      if (!img) return notFound(reply, "Capture image");
      reply.header("Content-Type", img.mime ?? "application/octet-stream");
      reply.header("Cache-Control", "private, max-age=86400");
      return reply.send(img.image);
    },
  );

  app.post(
    "/api/captures",
    {
      schema: {
        tags: ["captures"],
        summary: "Save a capture",
        description:
          "`multipart/form-data`: a `payload` field holding JSON `{ text, blocks, engines, title?, sourceId?, page?, notes? }` (usually POST /api/ocr's result) and an optional `file` field with the image. The payload is checked by hand, not by schema: only `text` (non-empty), `blocks` and `engines` are required.",
        consumes: ["multipart/form-data"],
      },
      config: docs.create,
    },
    async (req, reply) => {
      let payloadRaw: string | undefined;
      let imageBuffer: Buffer | undefined;
      let imageMime: string | null = null;

      for await (const part of req.parts()) {
        if (part.type === "file") {
          if (part.fieldname === "file") {
            imageBuffer = await part.toBuffer();
            imageMime = part.mimetype ?? null;
          } else {
            // Drain unexpected file parts so the request can complete.
            await part.toBuffer();
          }
        } else if (part.fieldname === "payload") {
          payloadRaw = part.value as string;
        }
      }

      if (!payloadRaw) {
        return reply.code(400).send({
          message: "Expected a `payload` field with the capture JSON",
        });
      }

      let input: CreateCaptureInput;
      try {
        input = JSON.parse(payloadRaw) as CreateCaptureInput;
      } catch {
        return reply.code(400).send({
          message: "`payload` must be valid JSON",
        });
      }

      if (!isValidPayload(input)) {
        return reply.code(400).send({
          message: "`payload` requires a non-empty text plus blocks[] and engines[]",
        });
      }

      const image =
        imageBuffer && imageBuffer.length > 0
          ? {
              buffer: imageBuffer,
              mime: imageMime,
              ...(await readImageMeta(imageBuffer)),
            }
          : null;

      const capture = await createCapture(input, image);
      return reply.code(201).send(capture);
    },
  );

  app.patch(
    "/api/captures/:id",
    {
      schema: {
        tags: ["captures"],
        summary: "Update a capture (partial)",
        description: "Send only the fields to change.",
        params: idParams,
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            title: {
              type: ["string", "null"],
              description: "Optional label.",
            },
            cleanedText: {
              type: ["string", "null"],
              description: "A tidied copy of the OCR text. The original `text` can't be changed.",
            },
            cleanedBlocks: {
              type: ["object", "null"],
              description:
                "The workbench cleanup `{ lines, groups, ignoredLangs }`, replaced whole. See the response " +
                "schema for each field.",
              additionalProperties: false,
              required: ["lines", "groups", "ignoredLangs"],
              properties: {
                lines: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["id", "text", "lang", "role", "group"],
                    properties: {
                      id: {
                        type: "string",
                      },
                      text: {
                        type: "string",
                      },
                      lang: {
                        type: "string",
                      },
                      role: {
                        type: "string",
                        enum: ["text", "furigana", "translation", "structure", "ignore"],
                      },
                      group: {
                        type: "string",
                      },
                    },
                  },
                },
                groups: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["id", "kind"],
                    properties: {
                      id: {
                        type: "string",
                      },
                      kind: {
                        type: "string",
                        enum: ["sentence", "vocab"],
                      },
                      link: {
                        type: ["string", "null"],
                      },
                    },
                  },
                },
                ignoredLangs: {
                  type: "array",
                  items: {
                    type: "string",
                  },
                },
              },
            },
            notes: {
              type: ["string", "null"],
              description: "Free notes.",
            },
            sourceId: {
              type: ["string", "null"],
              format: "uuid",
              description: "The Origin it came from, or null.",
            },
            page: {
              type: ["string", "null"],
              description: "Where in the origin.",
            },
            status: {
              type: "string",
              enum: ["new", "parsed"],
              description: "`new` or `parsed` (mined into sentences/vocab).",
            },
          },
        },
      },
      config: docs.update,
    },
    async (req, reply) => {
      const capture = await updateCapture(idOf(req), req.body as UpdateCaptureInput);
      if (!capture) return notFound(reply, "Capture");
      return capture;
    },
  );

  app.delete(
    "/api/captures/:id",
    {
      schema: {
        tags: ["captures"],
        summary: "Delete a capture",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteCapture(idOf(req));
      if (!deleted) return notFound(reply, "Capture");
      return reply.code(204).send();
    },
  );
}
