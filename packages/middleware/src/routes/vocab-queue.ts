import type { BlockWordInput, OfferWordInput, RenshuuWordStatus } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import {
  blockWordJsonSchema,
  ejectVocabJsonSchema,
  offerWordsJsonSchema,
  setRenshuuStatusJsonSchema,
  vocabIdsJsonSchema,
} from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { describeProps } from "@/routes/schemas/docs";
import { queueDocs as docs } from "@/routes/schemas/lookup-docs";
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

const offerBody = describeProps(offerWordsJsonSchema, {
  words:
    "Words to queue: `{ term, reading?, meaning?, language?, sourceId?, notes? }[]` (at least one). " +
    "`language` defaults to `ja`. Blocklisted words and words already in the vocab table (any state) are skipped.",
});

const idsBody = describeProps(vocabIdsJsonSchema, {
  ids: "Vocab ids (UUIDs), 1–200.",
});

const ejectBody = describeProps(ejectVocabJsonSchema, {
  reason: "Why it isn't worth studying; stored on the blocklist entry. Optional.",
});

const renshuuStatusBody = describeProps(setRenshuuStatusJsonSchema, {
  status:
    "What Renshuu showed: `unchecked`, `available` (in its dictionary, not studied), `studying` or " +
    "`not_found` (must be added there by hand). Does not change queueState.",
});

const blockBody = describeProps(blockWordJsonSchema, {
  term: "The word to block. Required.",
  reading: "Block only this reading. Omit to block the term under any reading.",
  reason: "Why. Optional.",
});

/**
 * The vocabulary queue: vocab rows are words on their way into Renshuu. These routes move a word
 * through the queue (`offer` → `mark-added` / `eject` / `restore`), ask Renshuu what it knows about
 * a word (read-only), and manage the blocklist that keeps ejected words out.
 */
export async function vocabQueueRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/api/vocab/offer",
    {
      schema: {
        summary: "Offer words to the Renshuu queue",
        description:
          "**The intake every word source should use.** Queues each word unless it is blocklisted or already a vocab item (any state, matched on term, and reading when both have one). Always 200; see `skipped`.",
        tags,
        body: offerBody,
      },
      config: docs.offer,
    },
    async req => {
      const { words } = req.body as { words: OfferWordInput[] };
      return offerWords(words);
    },
  );

  app.post(
    "/api/vocab/mark-added",
    {
      schema: {
        summary: "Mark words as added to Renshuu",
        description:
          "Sets `queueState: added` after the learner pasted them into Renshuu's bulk import or added them by hand. Rows are kept so links still resolve.",
        tags,
        body: idsBody,
      },
      config: docs.markAdded,
    },
    async req => {
      const { ids } = req.body as { ids: string[] };
      return markVocabAdded(ids);
    },
  );

  app.post(
    "/api/vocab/renshuu-check",
    {
      schema: {
        summary: "Look words up in Renshuu",
        description:
          "Read-only: asks Renshuu's dictionary about each word, one at a time, and records `renshuuStatus`/`renshuuWordId`. Nothing is written to Renshuu. A word already studied there moves from queued to added. An unreadable reply leaves the word `unchecked` rather than claiming it isn't in Renshuu.",
        tags,
        body: idsBody,
      },
      config: docs.renshuuCheck,
    },
    async (req, reply) => {
      const { ids } = req.body as { ids: string[] };
      try {
        return await checkRenshuu(ids);
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.post(
    "/api/vocab/:id/eject",
    {
      schema: {
        summary: "Eject a word from the queue",
        description:
          "Sets `queueState: ejected` and adds it to the blocklist so no source can queue it again. Undo with POST /api/vocab/{id}/restore.",
        tags,
        params: idParams,
        body: ejectBody,
      },
      config: docs.single("Ejected. The vocab item."),
    },
    async (req, reply) => {
      const { reason } = (req.body ?? {}) as { reason?: string | null };
      const updated = await ejectVocab(idOf(req), reason ?? null);
      if (!updated) return notFound(reply, "Vocab");
      return updated;
    },
  );

  app.post(
    "/api/vocab/:id/restore",
    {
      schema: {
        summary: "Put an ejected word back in the queue",
        description: "Sets `queueState: queued` and lifts the blocklist entries covering it.",
        tags,
        params: idParams,
      },
      config: docs.single("Restored. The vocab item."),
    },
    async (req, reply) => {
      const updated = await restoreVocab(idOf(req));
      if (!updated) return notFound(reply, "Vocab");
      return updated;
    },
  );

  app.post(
    "/api/vocab/:id/renshuu-status",
    {
      schema: {
        summary: "Record what Renshuu said about a word",
        description:
          "For when a lookup isn't possible or the bulk import reported a word missing. `not_found` moves it to the Not in Renshuu tab.",
        tags,
        params: idParams,
        body: renshuuStatusBody,
      },
      config: docs.single("Updated. The vocab item."),
    },
    async (req, reply) => {
      const { status } = req.body as { status: RenshuuWordStatus };
      const updated = await setRenshuuStatus(idOf(req), status);
      if (!updated) return notFound(reply, "Vocab");
      return updated;
    },
  );

  app.get(
    "/api/vocab-blocklist",
    {
      schema: {
        summary: "List blocked words",
        description: "Sorted by term.",
        tags,
      },
      config: docs.blocklist,
    },
    async () => listBlocklist(),
  );

  app.post(
    "/api/vocab-blocklist",
    {
      schema: {
        summary: "Block a word (the learner won't study it)",
        description:
          "Blocks a word that may not be in the queue at all; any queued copy is ejected. Blocking an already-blocked word changes nothing. " +
          "This is TripTap's \"Won't study\" mark (Renshuu has no such field): a blocked word is never queued, never counts as a new " +
          "word in `GET /api/discovery/i-plus-one`, is never blamed or suggested by `POST /api/study/feedback`, and is never looked up " +
          "in Renshuu. Use it when the learner says they won't study a word, e.g. with `reason: \"won't study\"`.",
        tags,
        body: blockBody,
      },
      config: docs.block,
    },
    async (req, reply) => {
      const input = req.body as BlockWordInput;
      const entries = await addToBlocklist(input.term, input.reading ?? null, input.reason ?? null);
      return reply.code(201).send(entries);
    },
  );

  app.delete(
    "/api/vocab-blocklist/:id",
    {
      schema: {
        summary: "Unblock a word",
        description: "Ejected items it covered go back to the queue.",
        tags,
        params: idParams,
      },
      config: docs.unblock,
    },
    async (req, reply) => {
      if (!(await removeFromBlocklist(idOf(req)))) return notFound(reply, "Blocklist entry");
      return reply.code(204).send();
    },
  );
}
