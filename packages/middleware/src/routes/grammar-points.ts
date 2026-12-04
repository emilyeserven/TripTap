import type { FastifyInstance } from "fastify";
import { idOf, notFound } from "@/routes/handlers";
import {
  condenseApplyDocs,
  condenseExportDocs,
  getGrammarPointDocs,
  listGrammarPointsDocs,
  updateGrammarPointDocs,
} from "@/routes/schemas/grammar-docs";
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
      description: "`settled` = the learner's vetted list (use this by default); `new` = unreviewed AI-lesson points; "
        + "`merged` / `dropped` = retired by the condensing pass. Omit for all.",
    },
    q: {
      type: "string",
      maxLength: 200,
      description: "Search: every word must appear in the title, summary, tag name or a construction's pattern or "
        + "meaning. Case-insensitive; 〜 and spaces are ignored, so `〜ても` finds `ても`.",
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
      summary: "List or search grammar points, optionally by status",
      description: "Read-only. Use `?status=settled` for the learner's real, vetted grammar list; `new` points are AI "
        + "suggestions that have not been reviewed and should not be presented as the learner's grammar.",
      querystring: listQuery,
    },
    config: listGrammarPointsDocs,
  }, async (req) => {
    const {
      status,
      q,
    } = req.query as { status?: GrammarPointStatus;
      q?: string; };
    return listGrammarPoints(status, q);
  });

  // Registered before `/:id` reads clearly; find-my-way matches static segments first either way.
  app.get("/api/grammar-points/condense/export", {
    schema: {
      tags: ["grammar-points"],
      summary: "Export new points and their settled neighbours for the condensing pass",
      description: "Input for the learner's condensing review (merge, keep or drop each `new` point). Read-only, but "
        + "only part of that workflow: do not run it unless the learner asks.",
    },
    config: condenseExportDocs,
  }, async () => exportForCondensing());

  app.post("/api/grammar-points/condense/apply", {
    schema: {
      tags: ["grammar-points"],
      summary: "Apply condensing decisions (merge / keep / drop new points)",
      description: "Writes. **Only when the learner explicitly asks**, normally from TripTap's own review screen. Only "
        + "`new` points can be decided; a merge only adds examples, tag and Renshuu id to its target. Decisions that break "
        + "these rules are skipped and reported, not applied.",
      body: applyCondenseJsonSchema,
    },
    config: condenseApplyDocs,
  }, async req => applyCondensing((req.body as ApplyCondenseInput).decisions));

  app.get("/api/grammar-points/:id", {
    schema: {
      tags: ["grammar-points"],
      summary: "One grammar point",
      description: "Read-only. Use it for the details (summary, nuance, constructions, examples) behind a `grammarPointId` "
        + "from analyze-sentence. 404 when it does not exist.",
      params: idParams,
    },
    config: getGrammarPointDocs,
  }, async (req, reply) => {
    const point = await getGrammarPoint(idOf(req));
    if (!point) return notFound(reply, "Grammar point");
    return point;
  });

  app.patch("/api/grammar-points/:id", {
    schema: {
      tags: ["grammar-points"],
      summary: "Edit a grammar point (partial)",
      description: "**Write only when the learner asks.** Send just the fields to change; the rest are kept. Arrays "
        + "(`examples`, `constructions`, …) are replaced whole, so send the full list.\n\n"
        + "- `status` may only be `settled`, `new` or `dropped`. `merged` is set only by the condensing pass (with "
        + "`mergedIntoId`), so a PATCH to `merged` is a 400.\n"
        + "- `{ \"ruleSlug\": \"te-shimau\" }` links the point to an analyzer rule (see GET /api/grammar/rules); "
        + "`{ \"ruleSlug\": null }` unlinks it. A point shows up in analyze-sentence `matches` only when it is `settled` "
        + "**and** linked.\n"
        + "- `id`, `origin` and `aiLessonId` are fixed. Unknown fields are silently dropped, not rejected, so check the "
        + "returned point to confirm the change. 404 when the point does not exist.",
      params: idParams,
      body: updateGrammarPointJsonSchema,
    },
    config: updateGrammarPointDocs,
  }, async (req, reply) => {
    const updated = await updateGrammarPoint(idOf(req), req.body as UpdateGrammarPointInput);
    if (!updated) return notFound(reply, "Grammar point");
    return updated;
  });
}
