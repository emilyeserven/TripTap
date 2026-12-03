import type { FastifyInstance } from "fastify";
import { idOf, notFound, sendMedia } from "@/routes/handlers";
import { idParams } from "@/routes/schemas/params";
import type { CreateVocabInput, UpdateVocabInput } from "@sentence-bank/types";
import { createVocabJsonSchema, isBlockedWord } from "@sentence-bank/types";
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
import { handleUpstreamError } from "@/routes/upstream-errors";

const createVocabBody = createVocabJsonSchema;

const bulkVocabBody = {
  type: "object",
  required: ["vocab"],
  additionalProperties: false,
  properties: {
    vocab: {
      type: "array",
      items: createVocabBody,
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
  app.get("/api/vocab", {
    schema: {
      tags: ["vocab"],
    },
  }, async () => listVocab());

  for (const which of ["audio", "image"] as const) {
    app.get(`/api/vocab/:id/${which}`, {
      schema: {
        tags: ["vocab"],
        params: idParams,
      },
    }, async (req, reply) => {
      try {
        const media = await getVocabMedia(idOf(req), which);
        return sendMedia(reply, media, `No ${which} for this vocab item`);
      }
      catch (err) {
        return handleUpstreamError(err, reply);
      }
    });
  }

  app.post("/api/vocab", {
    schema: {
      tags: ["vocab"],
      body: createVocabBody,
    },
  }, async (req, reply) => {
    const input = req.body as CreateVocabInput;
    // An ejected word stays ejected: adding it by hand means lifting the block first.
    if (isBlockedWord(await listBlocklist(), input)) {
      return reply.code(409).send({
        message: `"${input.term}" is on your vocabulary blocklist. Remove it from the blocklist to add it.`,
      });
    }
    const created = await createVocab(input);
    return reply.code(201).send(created);
  });

  app.post("/api/vocab/bulk", {
    schema: {
      tags: ["vocab"],
      body: bulkVocabBody,
    },
  }, async (req, reply) => {
    const {
      vocab: inputs,
    } = req.body as { vocab: CreateVocabInput[] };
    // Blocklisted words are dropped silently, so a capture or import can't re-queue an ejected word.
    const created = await createVocabMany(await withoutBlocked(inputs));
    return reply.code(201).send(created);
  });

  app.get("/api/vocab/:id/sentences", {
    schema: {
      tags: ["vocab"],
      params: idParams,
    },
  }, async (req) => {
    return getSentencesForVocab(idOf(req));
  });

  app.patch("/api/vocab/:id", {
    schema: {
      tags: ["vocab"],
      params: idParams,
      body: updateVocabBody,
    },
  }, async (req, reply) => {
    const updated = await updateVocab(idOf(req), req.body as UpdateVocabInput);
    if (!updated) return notFound(reply, "Vocab");
    return updated;
  });

  app.delete("/api/vocab/:id", {
    schema: {
      tags: ["vocab"],
      params: idParams,
    },
  }, async (req, reply) => {
    const deleted = await deleteVocab(idOf(req));
    if (!deleted) return notFound(reply, "Vocab");
    return reply.code(204).send();
  });
}
