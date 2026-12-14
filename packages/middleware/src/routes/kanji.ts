import type { KanjiListQuery, UpdateKanjiStatusInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import {
  KANJI_SOURCE_KINDS,
  KANJI_SORTS,
  KANJI_STATUSES,
  updateKanjiStatusJsonSchema,
} from "@sentence-bank/types";

import { notFound } from "@/routes/handlers";
import { describeProps } from "@/routes/schemas/docs";
import { kanjiDocs as docs } from "@/routes/schemas/lookup-docs";
import { getKanjiDetail, listKanji, setKanjiStatus } from "@/services/kanji";

const statusBody = describeProps(updateKanjiStatusJsonSchema, {
  status: "`new`, `learning` or `known`. Required.",
  note: "Free-text note. Omit to keep the current one, null to clear it.",
});

const listQuery = {
  type: "object",
  properties: {
    status: {
      type: "string",
      enum: [...KANJI_STATUSES],
      description: "Only characters with this mark (`new` includes never-marked ones).",
    },
    kind: {
      type: "string",
      enum: [...KANJI_SOURCE_KINDS],
      description: "Only characters that appear in at least one item of this kind.",
    },
    minOccurrences: {
      type: "integer",
      minimum: 1,
      description: "Only characters with at least this many total occurrences.",
    },
    sort: {
      type: "string",
      enum: [...KANJI_SORTS],
      description:
        "`occurrences` (default, most first), `recent` (last seen first) or `char` (code point).",
    },
  },
} as const;

/**
 * The `:char` path param.
 *
 * `maxLength: 2`, not 1: a supplementary-plane ideograph (Extension B and beyond, which real names
 * use) is one code point but two UTF-16 units, and Ajv measures `maxLength` in UTF-16 units. The
 * service treats anything that isn't actually in the corpus as not-found, so the loose bound costs
 * nothing. Fastify decodes path params, so handlers see the character, not its percent-encoding.
 */
const charParams = {
  type: "object",
  required: ["char"],
  properties: {
    char: {
      type: "string",
      minLength: 1,
      maxLength: 2,
      description: "One kanji (URL-encoded).",
    },
  },
} as const;

/**
 * The Kanji tracker, mounted under `/api/kanji`.
 *
 * Read-mostly and derived: the grid and detail are computed from the learner's corpus (see
 * `services/kanji/`), and the only write is the learner's own status for a character.
 */
export async function kanjiRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/kanji",
    {
      schema: {
        tags: ["kanji"],
        summary: "List kanji in the corpus",
        description:
          "Derived on read from sentences (all kinds), vocab, dialogue lines and writings. Characters marked but no longer in the corpus are left out.",
        querystring: listQuery,
      },
      config: docs.list,
    },
    async req => listKanji(req.query as KanjiListQuery),
  );

  app.get(
    "/api/kanji/:char",
    {
      schema: {
        tags: ["kanji"],
        summary: "One kanji and where it appears",
        params: charParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const { char } = req.params as { char: string };
      const detail = await getKanjiDetail(char);
      if (!detail) return notFound(reply, "Kanji");
      return detail;
    },
  );

  app.put(
    "/api/kanji/:char/status",
    {
      schema: {
        tags: ["kanji"],
        summary: "Mark a kanji new, learning or known",
        description: "Only characters that appear in the corpus can be marked (404 otherwise).",
        params: charParams,
        body: statusBody,
      },
      config: docs.setStatus,
    },
    async (req, reply) => {
      const { char } = req.params as { char: string };
      // Marking a character the corpus doesn't contain would strand a row nothing can ever surface.
      const detail = await getKanjiDetail(char);
      if (!detail) return notFound(reply, "Kanji");
      const saved = await setKanjiStatus(char, req.body as UpdateKanjiStatusInput);
      return {
        ...detail,
        status: saved.status,
        note: saved.note,
      };
    },
  );
}
