import type { FastifyInstance } from "fastify";
import { idOf, notFound } from "@/routes/handlers";
import { idParams } from "@/routes/schemas/params";
import type {
  ApplyCondenseInput,
  GrammarPointStatus,
  UpdateGrammarPointInput,
} from "@sentence-bank/types";
import {
  applyCondenseJsonSchema,
  GRAMMAR_POINT_STATUSES,
  updateGrammarPointJsonSchema,
} from "@sentence-bank/types";
import {
  applyCondensing,
  exportForCondensing,
  getGrammarPoint,
  listGrammarPoints,
  updateGrammarPoint,
} from "@/services/grammar-points";

const listQuery = {
  type: "object",
  properties: {
    status: {
      type: "string",
      enum: GRAMMAR_POINT_STATUSES,
    },
  },
} as const;

/**
 * Routes for the master grammar type, mounted under `/api/grammar-points`.
 *
 * There is no POST or DELETE yet: points are still created through the grammar-note editor and the
 * AI-lesson import, and synced in from there. The two `condense` routes are the export/import halves
 * of the LLM condensing pass.
 */
export async function grammarPointRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/grammar-points", {
    schema: {
      tags: ["grammar-points"],
      querystring: listQuery,
    },
  }, async (req) => {
    const {
      status,
    } = req.query as { status?: GrammarPointStatus };
    return listGrammarPoints(status);
  });

  // Registered before `/:id` reads clearly; find-my-way matches static segments first either way.
  app.get("/api/grammar-points/condense/export", {
    schema: {
      tags: ["grammar-points"],
    },
  }, async () => exportForCondensing());

  app.post("/api/grammar-points/condense/apply", {
    schema: {
      tags: ["grammar-points"],
      body: applyCondenseJsonSchema,
    },
  }, async req => applyCondensing((req.body as ApplyCondenseInput).decisions));

  app.get("/api/grammar-points/:id", {
    schema: {
      tags: ["grammar-points"],
      params: idParams,
    },
  }, async (req, reply) => {
    const point = await getGrammarPoint(idOf(req));
    if (!point) return notFound(reply, "Grammar point");
    return point;
  });

  app.patch("/api/grammar-points/:id", {
    schema: {
      tags: ["grammar-points"],
      params: idParams,
      body: updateGrammarPointJsonSchema,
    },
  }, async (req, reply) => {
    const updated = await updateGrammarPoint(idOf(req), req.body as UpdateGrammarPointInput);
    if (!updated) return notFound(reply, "Grammar point");
    return updated;
  });
}
