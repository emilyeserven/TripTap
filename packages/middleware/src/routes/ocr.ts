import type { FastifyInstance } from "fastify";

import { ocrDocs } from "@/routes/schemas/content-docs";
import { handleUpstreamError } from "@/routes/upstream-errors";
import { runOcr } from "@/services/ocr";

/**
 * OCR route, mounted at `/api/ocr`. Accepts a `multipart/form-data` upload with a single `file`
 * field and proxies it to the external OCR service (`OCR_SERVICE_URL`). All recognition compute
 * happens off-box; this endpoint only forwards the image and relays the result.
 */
export async function ocrRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/api/ocr",
    {
      schema: {
        tags: ["ocr"],
        summary: "Recognize text in an image",
        description:
          "`multipart/form-data` with the image in a `file` field. Tries each configured backend in turn (the `OCR_PROVIDERS` order, else self-hosted, OCR.space, Google Vision) until one succeeds. Nothing is saved: send the result to POST /api/captures to keep it.",
        consumes: ["multipart/form-data"],
      },
      config: ocrDocs,
    },
    async (req, reply) => {
      const file = await req.file();
      if (!file) {
        return reply.code(400).send({
          message: "Expected an image file upload",
        });
      }

      const buffer = await file.toBuffer();

      try {
        const result = await runOcr(buffer, file.filename, file.mimetype);
        return result;
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );
}
