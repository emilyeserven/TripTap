import type { FastifyInstance, FastifyReply } from "fastify";
import type { AnalyzeSentenceInput } from "@sentence-bank/types";
import { ANALYZE_SENTENCE_MAX_LENGTH } from "@sentence-bank/types";

import { analyzeSentence, TokenizerUnavailable } from "@/services/grammar-analysis";
import { listRules, suggestRuleLinks } from "@/services/grammar-analysis/rule-links";

const inputSchema = {
  type: "object",
  required: ["sentence"],
  properties: {
    sentence: {
      type: "string",
      minLength: 1,
      maxLength: ANALYZE_SENTENCE_MAX_LENGTH,
      pattern: "\\S",
    },
    context: {
      type: "string",
      maxLength: 2000,
    },
    minConfidence: {
      type: "number",
      minimum: 0,
      maximum: 1,
    },
  },
  additionalProperties: false,
} as const;

async function run(input: AnalyzeSentenceInput, reply: FastifyReply) {
  try {
    return await analyzeSentence(input);
  }
  catch (err) {
    if (err instanceof TokenizerUnavailable) {
      return reply.code(503).send({
        message: err.message,
      });
    }
    throw err;
  }
}

/**
 * Deterministic grammar analysis, mounted at `/api/grammar/analyze-sentence`.
 *
 * `GET` takes the input as a query string (the shape an LLM tool call wants); `POST` takes the same
 * fields as a JSON body, for long sentences that are awkward to URL-encode. Both return the same
 * result. Only vetted grammar point ids ever appear in `matches`.
 */
export async function grammarAnalysisRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/grammar/analyze-sentence", {
    schema: {
      tags: ["grammar-analysis"],
      querystring: inputSchema,
    },
  }, async (req, reply) => run(req.query as AnalyzeSentenceInput, reply));

  app.post("/api/grammar/analyze-sentence", {
    schema: {
      tags: ["grammar-analysis"],
      body: inputSchema,
    },
  }, async (req, reply) => run(req.body as AnalyzeSentenceInput, reply));

  app.get("/api/grammar/rules", {
    schema: {
      tags: ["grammar-analysis"],
    },
  }, async () => listRules());

  // Proposals only; accepted links are written with PATCH /api/grammar-points/:id { ruleSlug }.
  app.get("/api/grammar/rule-links/suggestions", {
    schema: {
      tags: ["grammar-analysis"],
    },
  }, async () => suggestRuleLinks());
}
