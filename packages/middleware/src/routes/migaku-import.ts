import type { CommitMigakuImportInput } from "@sentence-bank/types";
import type { FastifyInstance, FastifyReply } from "fastify";

import { idOf, notFound } from "@/routes/handlers";
import { migakuDocs as docs } from "@/routes/schemas/lookup-docs";
import { idParams } from "@/routes/schemas/params";
import { handleUpstreamError } from "@/routes/upstream-errors";
import {
  commitImport,
  createImport,
  deleteImportedDeck,
  discardImport,
  getCandidateMedia,
  getImport,
  listImports,
  MigakuImportNotFoundError,
  MigakuParseError,
  reconcileMedia,
} from "@/services/migaku";

/** `.apkg` uploads bundle a media collection, so allow a much larger body than the 10 MiB default. */
const MAX_APKG_BYTES = 250 * 1024 * 1024;

const mediaParams = {
  type: "object",
  required: ["id", "candidateId"],
  properties: {
    id: {
      type: "string",
      format: "uuid",
    },
    candidateId: {
      type: "string",
      description: "A candidate id from the import's `candidates`.",
    },
  },
} as const;

const commitBody = {
  type: "object",
  required: ["language", "deckName", "items"],
  additionalProperties: false,
  properties: {
    language: {
      type: "string",
      minLength: 1,
      description: "Target language stamped on every created row, e.g. `Japanese`.",
    },
    deckName: {
      type: "string",
      minLength: 1,
      description:
        "Deck name, tagged onto every created row as `deck:<name>` for filtering. Rows are also stamped with the import id, which is what DELETE …/cards deletes by.",
    },
    items: {
      type: "array",
      description:
        "Every reviewed candidate: `include: false` skips it; `kind`, `text`, `meaning`, `notes`, `tags` carry edits. `dedupAction` for an `alreadyExists` candidate: `link` (default; reuse the existing row), `skip`, or `new` (create a duplicate).",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "include", "kind", "text"],
        properties: {
          id: {
            type: "string",
          },
          include: {
            type: "boolean",
          },
          kind: {
            type: "string",
            enum: ["sentence", "vocab"],
          },
          text: {
            type: "string",
          },
          meaning: {
            type: ["string", "null"],
          },
          notes: {
            type: ["string", "null"],
          },
          tags: {
            type: ["string", "null"],
          },
          dedupAction: {
            type: "string",
            enum: ["link", "skip", "new"],
          },
        },
      },
    },
    groups: {
      type: "array",
      description:
        "Migaku format only, per note group: `link` writes sentence ↔ vocab links; `imageTarget` puts the note's image on `none`, `sentence`, `vocab` or `both`.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "link", "imageTarget"],
        properties: {
          id: {
            type: "string",
          },
          link: {
            type: "boolean",
          },
          imageTarget: {
            type: "string",
            enum: ["none", "sentence", "vocab", "both"],
          },
        },
      },
    },
  },
} as const;

/** Map Migaku/media error classes to HTTP status codes; rethrow anything else. */
function handleError(err: unknown, reply: FastifyReply): FastifyReply {
  if (err instanceof MigakuParseError)
    return reply.code(422).send({
      message: err.message,
    });
  if (err instanceof MigakuImportNotFoundError)
    return reply.code(404).send({
      message: err.message,
    });
  return handleUpstreamError(err, reply);
}

/** Routes for importing Migaku `.apkg` decks, mounted under `/api/migaku-imports`. */
export async function migakuImportRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/migaku-imports",
    {
      schema: {
        tags: ["migaku-import"],
        summary: "List Migaku/Anki imports",
        description: "Newest first.",
      },
      config: docs.list,
    },
    async () => listImports(),
  );

  app.post(
    "/api/migaku-imports",
    {
      schema: {
        tags: ["migaku-import"],
        summary: "Upload an .apkg deck",
        description:
          "`multipart/form-data` with the deck in a field named `file` (max 250 MiB). Parses it into candidates and stages the package in object storage; nothing reaches the bank until POST /api/migaku-imports/{id}/commit.",
        consumes: ["multipart/form-data"],
      },
      config: docs.upload,
    },
    async (req, reply) => {
      const file = await req.file({
        limits: {
          fileSize: MAX_APKG_BYTES,
        },
      });
      if (!file)
        return reply.code(400).send({
          message: "Expected a .apkg file upload",
        });
      const buffer = await file.toBuffer();
      if (file.file.truncated) {
        return reply.code(413).send({
          message: "The .apkg file is too large to import",
        });
      }
      try {
        const created = await createImport(buffer, file.filename);
        return reply.code(201).send(created);
      } catch (err) {
        return handleError(err, reply);
      }
    },
  );

  app.get(
    "/api/migaku-imports/:id",
    {
      schema: {
        tags: ["migaku-import"],
        summary: "One import with its candidates",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const detail = await getImport(idOf(req));
      if (!detail) return notFound(reply, "Import");
      return detail;
    },
  );

  for (const which of ["audio", "image"] as const) {
    app.get(
      `/api/migaku-imports/:id/candidates/:candidateId/${which}`,
      {
        schema: {
          tags: ["migaku-import"],
          summary: `Preview a candidate's ${which} (binary)`,
          description: "Read from the staged package, so only available before commit or discard.",
          params: mediaParams,
        },
        config: docs.media(which),
      },
      async (req, reply) => {
        const { id, candidateId } = req.params as { id: string; candidateId: string };
        try {
          const media = await getCandidateMedia(id, candidateId, which);
          if (!media)
            return reply.code(404).send({
              message: `No ${which} for this candidate`,
            });
          reply.header("Content-Type", media.contentType);
          reply.header("Cache-Control", "private, max-age=3600");
          return reply.send(media.body);
        } catch (err) {
          return handleError(err, reply);
        }
      },
    );
  }

  app.post(
    "/api/migaku-imports/:id/commit",
    {
      schema: {
        tags: ["migaku-import"],
        summary: "Commit a reviewed import",
        description:
          "Creates the kept sentences and vocab (with media), writes links, then deletes the staged package and marks the import committed. Can run once per import.",
        params: idParams,
        body: commitBody,
      },
      config: docs.commit,
    },
    async (req, reply) => {
      try {
        const result = await commitImport(idOf(req), req.body as CommitMigakuImportInput);
        return result;
      } catch (err) {
        return handleError(err, reply);
      }
    },
  );

  app.post(
    "/api/migaku-imports/reconcile",
    {
      schema: {
        tags: ["migaku-import"],
        summary: "Sweep orphaned media",
        description:
          "Deletes objects in the media bucket that no sentence, vocab item or staged import references, skipping anything changed in the last hour. Try `dryRun=true` first.",
        querystring: {
          type: "object",
          properties: {
            dryRun: {
              type: "boolean",
              default: false,
              description: "true: only count the orphans, delete nothing.",
            },
          },
        },
      },
      config: docs.reconcile,
    },
    async (req, reply) => {
      const { dryRun } = req.query as { dryRun?: boolean };
      try {
        return await reconcileMedia({
          dryRun: dryRun ?? false,
        });
      } catch (err) {
        return handleError(err, reply);
      }
    },
  );

  app.delete(
    "/api/migaku-imports/:id",
    {
      schema: {
        tags: ["migaku-import"],
        summary: "Discard an import",
        description:
          "Deletes the import record and its staged package. Rows already committed stay.",
        params: idParams,
      },
      config: docs.discard,
    },
    async (req, reply) => {
      const deleted = await discardImport(idOf(req));
      if (!deleted) return notFound(reply, "Import");
      return reply.code(204).send();
    },
  );

  // Destructive: delete the bank rows this import created (by import id) and the import record.
  app.delete(
    "/api/migaku-imports/:id/cards",
    {
      schema: {
        tags: ["migaku-import"],
        summary: "Delete an import's deck from the bank",
        description:
          "**Destructive:** deletes the sentences and vocab items this import created (matched by import id, so another import with the same deck name is untouched), their media, and the import record. Legacy rows tagged `deck:<deckName>` that predate import ids and couldn't be attributed to one import are kept and counted in `legacySentencesKept`/`legacyVocabKept`; find them with the deck filter on the Sentences page.",
        params: idParams,
      },
      config: docs.deleteCards,
    },
    async (req, reply) => {
      const result = await deleteImportedDeck(idOf(req));
      if (!result) return notFound(reply, "Import");
      return result;
    },
  );
}
