import type { FastifyInstance } from "fastify";
import {
  blockWordJsonSchema,
  ejectVocabJsonSchema,
  offerWordsJsonSchema,
  setRenshuuStatusJsonSchema,
  vocabIdsJsonSchema,
  type BlockWordInput,
  type OfferWordInput,
  type RenshuuWordStatus,
} from "@sentence-bank/types";
import { idOf, notFound } from "@/routes/handlers";
import { idParams } from "@/routes/schemas/params";
import { handleUpstreamError } from "@/routes/upstream-errors";
import {
  addToBlocklist,
  checkRenshuu,
  ejectVocab,
  listBlocklist,
  markVocabAdded,
  offerWords,
  removeFromBlocklist,
  restoreVocab,
  setRenshuuStatus,
} from "@/services/vocab-queue";

const tags = ["vocab-queue"];

/**
 * The vocabulary queue: vocab rows are words on their way into Renshuu. These routes move a word
 * through the queue (`offer` → `mark-added` / `eject` / `restore`), ask Renshuu what it knows about
 * a word (read-only), and manage the blocklist that keeps ejected words out.
 */
export async function vocabQueueRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/vocab/offer", {
    schema: {
      tags,
      body: offerWordsJsonSchema,
    },
  }, async (req) => {
    const {
      words,
    } = req.body as { words: OfferWordInput[] };
    return offerWords(words);
  });

  app.post("/api/vocab/mark-added", {
    schema: {
      tags,
      body: vocabIdsJsonSchema,
    },
  }, async (req) => {
    const {
      ids,
    } = req.body as { ids: string[] };
    return markVocabAdded(ids);
  });

  app.post("/api/vocab/renshuu-check", {
    schema: {
      tags,
      body: vocabIdsJsonSchema,
    },
  }, async (req, reply) => {
    const {
      ids,
    } = req.body as { ids: string[] };
    try {
      return await checkRenshuu(ids);
    }
    catch (err) {
      return handleUpstreamError(err, reply);
    }
  });

  app.post("/api/vocab/:id/eject", {
    schema: {
      tags,
      params: idParams,
      body: ejectVocabJsonSchema,
    },
  }, async (req, reply) => {
    const {
      reason,
    } = (req.body ?? {}) as { reason?: string | null };
    const updated = await ejectVocab(idOf(req), reason ?? null);
    if (!updated) return notFound(reply, "Vocab");
    return updated;
  });

  app.post("/api/vocab/:id/restore", {
    schema: {
      tags,
      params: idParams,
    },
  }, async (req, reply) => {
    const updated = await restoreVocab(idOf(req));
    if (!updated) return notFound(reply, "Vocab");
    return updated;
  });

  app.post("/api/vocab/:id/renshuu-status", {
    schema: {
      tags,
      params: idParams,
      body: setRenshuuStatusJsonSchema,
    },
  }, async (req, reply) => {
    const {
      status,
    } = req.body as { status: RenshuuWordStatus };
    const updated = await setRenshuuStatus(idOf(req), status);
    if (!updated) return notFound(reply, "Vocab");
    return updated;
  });

  app.get("/api/vocab-blocklist", {
    schema: {
      tags,
    },
  }, async () => listBlocklist());

  app.post("/api/vocab-blocklist", {
    schema: {
      tags,
      body: blockWordJsonSchema,
    },
  }, async (req, reply) => {
    const input = req.body as BlockWordInput;
    const entries = await addToBlocklist(input.term, input.reading ?? null, input.reason ?? null);
    return reply.code(201).send(entries);
  });

  app.delete("/api/vocab-blocklist/:id", {
    schema: {
      tags,
      params: idParams,
    },
  }, async (req, reply) => {
    if (!(await removeFromBlocklist(idOf(req)))) return notFound(reply, "Blocklist entry");
    return reply.code(204).send();
  });
}
