import type { FastifyInstance } from "fastify";
import { idOf, notFound } from "@/routes/handlers";
import {
  condenseApplyDocs,
  condenseExportDocs,
  createGrammarPointDocs,
  getGrammarPointDocs,
  listGrammarPointsDocs,
  refreshRenshuuJlptDocs,
  updateGrammarPointDocs,
} from "@/routes/schemas/grammar-docs";
import { idParams } from "@/routes/schemas/params";
import type {
  ApplyCondenseInput,
  CreateGrammarPointInput,
  GrammarPointStatus,
  UpdateGrammarPointInput,
} from "@sentence-bank/types";
import {
  applyCondenseJsonSchema,
  createGrammarPointJsonSchema,
  GRAMMAR_POINT_STATUSES,
  updateGrammarPointJsonSchema,
} from "@sentence-bank/types";
import {
  applyCondensing,
  createGrammarPoint,
  exportForCondensing,
  getGrammarPoint,
  GrammarPointExistsError,
  InvalidRenshuuGrammarIdError,
  refreshRenshuuJlpt,
  listGrammarPoints,
  UnknownRuleSlugError,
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
 * POST creates a point directly (origin `created`); points also still arrive from the grammar-note
 * editor and the AI-lesson import, synced in from there. There is no DELETE: `status: dropped`
 * retires a point. The two `condense` routes are the export/import halves of the LLM condensing pass.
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

  app.post("/api/grammar-points", {
    schema: {
      tags: ["grammar-points"],
      summary: "Create a grammar point",
      description: "**Write only when the learner asks** for a grammar point to be added. Only `title` is required; "
        + "send what you know, and it can be filled in later with PATCH.\n\n"
        + "- **Search first** with GET /api/grammar-points?q=… so you don't add a point the learner already has. A "
        + "`settled` or `new` point with the same title (case, 〜 and spaces ignored) and the same `nuance` is a 409 "
        + "that returns it as `existing`; PATCH that one instead. Two usages of one form (は as topic marker, は as "
        + "contrast) are separate points told apart by `nuance`, so always set `nuance` when the form has several uses.\n"
        + "- `status` defaults to `settled`: the learner's vetted list, so the point can go into goals "
        + "(PUT /api/study/goals `grammarPointIds`) and i+1 discovery straight away. Send `\"status\": \"new\"` when you "
        + "are proposing a point rather than adding one the learner asked for; it then waits for the condensing review "
        + "and is not presented as the learner's grammar.\n"
        + "- `ruleSlug` links it to an analyzer rule (GET /api/grammar/rules; an unknown slug is a 400). A point appears "
        + "in analyze-sentence `matches` and works as an i+1 grammar target only when it is `settled` **and** linked. "
        + "GET /api/grammar/rule-links/suggestions proposes a rule once the point has examples (the learner reviews those).\n"
        + "- `renshuuGrammarId` links the matching renshuu.org grammar entry: its id, or its page link (only the id is "
        + "stored). Find it with GET /api/renshuu/grammar/search; leave it out when unsure.\n"
        + "- `examples` / `easyExamples` are `{ jp, en }` pairs; put the pattern's explanation in `summary` (Markdown). "
        + "Constructions, relations and resources can't be set here. `tagId`/`tagName` (a Grammar-channel tag from the "
        + "bookmarks app) are optional; leave them out unless you have a real tag.\n"
        + "- The new point has `origin: created` and shows on the learner's /grammar page. Unknown fields are dropped "
        + "silently, so check the returned point.",
      body: createGrammarPointJsonSchema,
    },
    config: createGrammarPointDocs,
  }, async (req, reply) => {
    try {
      const created = await createGrammarPoint(req.body as CreateGrammarPointInput);
      return reply.code(201).send(created);
    }
    catch (err) {
      if (err instanceof GrammarPointExistsError) {
        return reply.code(409).send({
          message: err.message,
          existing: err.existing,
        });
      }
      if (err instanceof UnknownRuleSlugError || err instanceof InvalidRenshuuGrammarIdError) {
        return reply.code(400).send({
          message: err.message,
        });
      }
      throw err;
    }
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

  app.post("/api/grammar-points/renshuu-jlpt", {
    schema: {
      tags: ["grammar-points"],
      summary: "Read JLPT levels from Renshuu for linked points not checked yet",
      description: "Writes `jlpt` only. Asks Renshuu about up to 20 linked grammar entries TripTap hasn't checked yet "
        + "and stores the JLPT level Renshuu tags each with, when it sends one. Each entry is asked about once: the "
        + "answer (or the lack of a level) is kept in TripTap, so repeat calls cost Renshuu nothing once `remaining` "
        + "is 0. A point linked from now on is checked when the link is saved. Set a level by hand with PATCH "
        + "`{ \"jlpt\": \"N4\" }`.",
    },
    config: refreshRenshuuJlptDocs,
  }, async () => refreshRenshuuJlpt());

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
        + "- `{ \"renshuuGrammarId\": \"184\" }` links the point to that renshuu.org grammar entry; a link "
        + "(`https://www.renshuu.org/grammar/184/…`) works too, and only the id is stored. Find the id with GET "
        + "/api/renshuu/grammar/search. `null` unlinks. The point's `renshuuGrammarUrl` is its Renshuu page. Linking "
        + "an entry TripTap hasn't checked before also reads Renshuu's JLPT tag for it into `jlpt` (once; the "
        + "level is then kept in TripTap).\n"
        + "- `{ \"jlpt\": \"N4\" }` sets the JLPT level by hand (`N5`…`N1`, or `null`); it wins over Renshuu's.\n"
        + "- `id`, `origin` and `aiLessonId` are fixed. Unknown fields are silently dropped, not rejected, so check the "
        + "returned point to confirm the change. 404 when the point does not exist.",
      params: idParams,
      body: updateGrammarPointJsonSchema,
    },
    config: updateGrammarPointDocs,
  }, async (req, reply) => {
    try {
      const updated = await updateGrammarPoint(idOf(req), req.body as UpdateGrammarPointInput);
      if (!updated) return notFound(reply, "Grammar point");
      return updated;
    }
    catch (err) {
      if (err instanceof InvalidRenshuuGrammarIdError) {
        return reply.code(400).send({
          message: err.message,
        });
      }
      throw err;
    }
  });
}
