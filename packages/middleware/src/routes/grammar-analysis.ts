import type { AnalyzeSentenceInput } from "@sentence-bank/types";
import type { FastifyInstance, FastifyReply } from "fastify";

import { ANALYZE_SENTENCE_MAX_LENGTH } from "@sentence-bank/types";

import { analyzeDocs, ruleLinkSuggestionsDocs, rulesDocs } from "@/routes/schemas/grammar-docs";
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
      description:
        "One Japanese sentence. It is NFKC-normalized, and every offset in the response indexes the normalized `sentence`.",
    },
    context: {
      type: "string",
      maxLength: 2000,
      description: "Optional preceding sentence(s). Accepted but not used by the current rules.",
    },
    minConfidence: {
      type: "number",
      minimum: 0,
      maximum: 1,
      description: "Drop readings below this confidence (default 0.15).",
    },
  },
  additionalProperties: false,
} as const;

async function run(input: AnalyzeSentenceInput, reply: FastifyReply) {
  try {
    return await analyzeSentence(input);
  } catch (err) {
    if (err instanceof TokenizerUnavailable) {
      return reply.code(503).send({
        message: err.message,
      });
    }
    throw err;
  }
}

const ANALYZE_DESCRIPTION = [
  "Deterministic grammar analysis: tokenizes the sentence, matches code-reviewed rules, and reports which of the " +
    "learner's grammar points it found, where, and why. **TripTap is the engine and you are the presenter:** explain " +
    "what is in the response; never add grammar points, readings or JLPT levels that are not in it.",
  "",
  "- `matches[]`: **only grammar points that are `settled` and linked to an analyzer rule** (`ruleSlug`). Each has a " +
    "`span`, a `tokenRange`, and `readings` best first, with `confidence` (0–1; readings of one span sum to at most 1), " +
    "`evidence` (the features and token indexes behind it: base your explanation on these) and optional `jlpt` / " +
    "`renshuuGrammarId` lookup info. `parentMatchIndex` is set when a match sits inside another one.",
  "- **`ambiguous: true`** means the top two readings are within 0.25 of each other: present every reading with its " +
    "confidence rather than silently picking one.",
  '- `unrecognized[]`: spans a rule caught that are not in the learner\'s vetted list. `reason: "point-not-vetted"` ' +
    'means a rule fired but no settled point is linked to it (`ruleSlug` names the rule); `reason: "no-rule"` means it ' +
    'looks grammatical but no rule covers it. Mention these as "not in your grammar list yet", never as confirmed grammar points.',
  "- `tokens[]`: surface, lemma, katakana reading, coarse `pos`, conjugation; `engine.rulesVersion` changes whenever " +
    "the rules or the vetted points change.",
  "",
  "Read-only. **400**: empty, blank or over-long `sentence`. **503**: the tokenizer is not ready (it " +
    "loads on first use); retry after a few seconds.",
].join("\n");

/**
 * Deterministic grammar analysis, mounted at `/api/grammar/analyze-sentence`.
 *
 * `GET` takes the input as a query string (the shape an LLM tool call wants); `POST` takes the same
 * fields as a JSON body, for long sentences that are awkward to URL-encode. Both return the same
 * result. Only vetted grammar point ids ever appear in `matches`.
 */
export async function grammarAnalysisRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/grammar/analyze-sentence",
    {
      schema: {
        tags: ["grammar-analysis"],
        summary: "Find the learner's vetted grammar points in a sentence (query-string form)",
        description: ANALYZE_DESCRIPTION,
        querystring: inputSchema,
      },
      config: analyzeDocs,
    },
    async (req, reply) => run(req.query as AnalyzeSentenceInput, reply),
  );

  app.post(
    "/api/grammar/analyze-sentence",
    {
      schema: {
        tags: ["grammar-analysis"],
        summary:
          "Find the learner's vetted grammar points in a sentence (JSON-body form, for long sentences)",
        description: `Same as the GET, with the input as a JSON body. Prefer it for long sentences.\n\n${ANALYZE_DESCRIPTION}`,
        body: inputSchema,
      },
      config: analyzeDocs,
    },
    async (req, reply) => run(req.body as AnalyzeSentenceInput, reply),
  );

  app.get(
    "/api/grammar/rules",
    {
      schema: {
        tags: ["grammar-analysis"],
        summary: "Every analyzer rule, with the settled grammar points linked to it",
        description:
          "Read-only: `[{ slug, title, linkedPointIds[] }]`. A rule with no linked point reports its hits as " +
          "`unrecognized` (`point-not-vetted`). Rules are code, so there is nothing to write here: a point is linked to a " +
          'rule with `PATCH /api/grammar-points/{id}` `{ "ruleSlug": "…" }`, and only when the learner asks.',
      },
      config: rulesDocs,
    },
    async () => listRules(),
  );

  // Proposals only; accepted links are written with PATCH /api/grammar-points/:id { ruleSlug }.
  app.get(
    "/api/grammar/rule-links/suggestions",
    {
      schema: {
        tags: ["grammar-analysis"],
        summary: "Proposed analyzer rule for each settled grammar point (proposals only)",
        description:
          "Read-only proposals: for each settled point, `{ pointId, title, nuance, currentSlug, suggestion, " +
          "alternatives[], examplesChecked }`, where `suggestion` (null when no rule fits) and each alternative are " +
          "`{ slug, title, score, reasons[], alsoLinkedTo[] }`. **Do not apply these yourself:** the learner reviews them in " +
          "TripTap (Grammar → Link rules). Only if they explicitly ask, apply one with `PATCH /api/grammar-points/{id}` " +
          '`{ "ruleSlug": "…" }`.',
      },
      config: ruleLinkSuggestionsDocs,
    },
    async () => suggestRuleLinks(),
  );
}
