import type { CreateSourceInput, UpdateSourceInput } from "@sentence-bank/types";
import type { FastifyInstance, FastifyReply } from "fastify";

import { createSourceJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, errorResponse, str } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createSource,
  deleteSource,
  InvalidSourceParentError,
  listSources,
  updateSource,
} from "@/services/sources";

const createSourceBody = describeProps(createSourceJsonSchema, {
  name: "Display name, e.g. `よつばと！ vol. 1`. Required.",
  type: "Free-text kind, e.g. `book`, `show`, `article`.",
  author: "Author or creator.",
  url: "A link to this exact tier (each nesting level keeps its own).",
  notes: "Free notes.",
  parentId:
    "The origin it sits inside (magazine → issue → page), or null for top level. Must exist and must not be this origin or one of its descendants (400).",
  textLevel:
    "`graded` (written for learners) or `native`. Null inherits from the parent chain; the origin's sentences inherit it unless they override it.",
});

const updateSourceBody = updateBodyOf(createSourceBody);

const docs = crudDocs(
  "Source",
  entitySchema(
    "An Origin: where a sentence, vocab item, capture or reading came from (a book, show, article, or a page inside one). Nests via parentId.",
    {
      id: str("Origin id (UUID)."),
      createdAt: str("Created (ISO timestamp)."),
    },
    createSourceBody,
  ),
);

const badParent = errorResponse(
  "Validation failed, `Parent source not found`, or `A source cannot be nested inside itself or one of its own sub-sources`.",
);
const parentDocs = {
  create: {
    docResponses: {
      ...docs.create.docResponses,
      400: badParent,
    },
  },
  update: {
    docResponses: {
      ...docs.update.docResponses,
      400: badParent,
    },
  },
};

/**
 * Map a rejected `parentId` to a 400, rethrowing anything else so genuine bugs still surface as
 * 500s. The hierarchy rules the FK can't express — the parent must exist, and must not sit inside
 * the source being re-parented — are the service's to enforce, and both read as bad input.
 */
function handleInvalidParent(err: unknown, reply: FastifyReply): FastifyReply {
  if (err instanceof InvalidSourceParentError) {
    return reply.code(400).send({
      message: err.message,
    });
  }
  throw err;
}

/** Routes for the source taxonomy, mounted under `/api/sources`. */
export async function sourceRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/sources",
    {
      schema: {
        tags: ["sources"],
        summary: "List origins",
        description:
          "Every origin, flat and sorted by name. Rebuild the tree from `parentId`; filtering by an origin in the app matches its whole subtree.",
      },
      config: docs.list,
    },
    async () => listSources(),
  );

  app.post(
    "/api/sources",
    {
      schema: {
        tags: ["sources"],
        summary: "Create an origin",
        body: createSourceBody,
      },
      config: parentDocs.create,
    },
    async (req, reply) => {
      try {
        const source = await createSource(req.body as CreateSourceInput);
        return reply.code(201).send(source);
      } catch (err) {
        return handleInvalidParent(err, reply);
      }
    },
  );

  app.patch(
    "/api/sources/:id",
    {
      schema: {
        tags: ["sources"],
        summary: "Update an origin (partial)",
        description: "Send only the fields to change. Re-parenting is checked for cycles.",
        params: idParams,
        body: updateSourceBody,
      },
      config: parentDocs.update,
    },
    async (req, reply) => {
      try {
        const source = await updateSource(idOf(req), req.body as UpdateSourceInput);
        if (!source) return notFound(reply, "Source");
        return source;
      } catch (err) {
        return handleInvalidParent(err, reply);
      }
    },
  );

  app.delete(
    "/api/sources/:id",
    {
      schema: {
        tags: ["sources"],
        summary: "Delete an origin",
        description:
          "Children become top-level and items that referenced it keep existing with `sourceId` cleared. Nothing cascades.",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const ok = await deleteSource(idOf(req));
      if (!ok) return notFound(reply, "Source");
      return reply.code(204).send();
    },
  );
}
