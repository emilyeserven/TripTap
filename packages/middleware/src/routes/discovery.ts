import type { IPlusOneQuery } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { MAX_MAX_UNKNOWN, SIMPLE_MAX_CHARS, SIMPLE_MODES } from "@sentence-bank/types";

import { iPlusOneDocs } from "@/routes/schemas/discovery-docs";
import { DiscoveryError, discoverIPlusOne } from "@/services/discovery";
import { TokenizerUnavailable } from "@/services/grammar-analysis";

const querySchema = {
  type: "object",
  required: ["target"],
  properties: {
    target: {
      type: "string",
      minLength: 1,
      maxLength: 100,
      pattern: "\\S",
      description:
        "A word (食べる; a conjugated form is reduced to its dictionary form), or a settled grammar " +
        "point's id, rule slug (`te-shimau`) or title (〜てしまう).",
    },
    targetKind: {
      type: "string",
      enum: ["vocab", "grammar", "auto"],
      description: "Default `auto`: a settled grammar point if one matches `target`, else a word.",
    },
    search: {
      type: "string",
      maxLength: 100,
      description:
        "Text sent to the searches. Defaults to the word, or the grammar point's pattern (e.g. てしまう). " +
        "Try another form (e.g. しまった) when a grammar target finds too little.",
    },
    quota: {
      type: "string",
      maxLength: 100,
      description:
        "Sentences per source as `source:count` pairs, sources `renshuu`, `tatoeba`, `bank` (the " +
        "learner's sentence bank), at most 10 each. Default `renshuu:3,tatoeba:2`.",
    },
    maxUnknown: {
      type: "integer",
      minimum: 1,
      maximum: MAX_MAX_UNKNOWN,
      description:
        "New parts allowed per sentence, the target included. Default 2 (i+2); 1 is strict i+1.",
    },
    profileOverride: {
      type: "string",
      maxLength: 4000,
      description:
        'JSON mastery overrides for this call only, e.g. `{"vocab":{"走る":0.9},"grammar":' +
        '{"<point id>":0.2}}`. Values 0–1; 0.7 and up counts as known. Use it when the learner tells you ' +
        "they know (or don't know) something TripTap can't see. Nothing is saved.",
    },
    simple: {
      type: "string",
      enum: [...SIMPLE_MODES],
      description:
        "What to do with **overly simple** sentences (each sentence's `simple` flag): `include` (default, " +
        "keep them), `limit-one` (at most one in the whole response) or `exclude` (none). A sentence is overly " +
        `simple when it is ${SIMPLE_MAX_CHARS} characters or shorter (punctuation and spaces not counted), or when ` +
        "besides the target it has at most one other content word and no other grammar point, i.e. too little " +
        "context to learn the target from. Use `limit-one` or `exclude` when the learner asks for richer " +
        "examples. Left-out sentences are replaced by the next best, and counted in `simpleSkipped`. Grammar " +
        'inside `simpleGrammar` doesn\'t count as "other grammar".',
    },
    simpleGrammar: {
      type: "string",
      maxLength: 500,
      description:
        "The learner's baseline of **simple grammar**, which doesn't make a sentence less simple. A JLPT " +
        "level (`n5`…`n1`: that level and everything easier) and/or grammar point ids or rule slugs (`te-shimau`), " +
        "comma-separated, e.g. `n5,te-shimau`; `none` for no baseline. Default `n5`. Only changes the results when " +
        "`simple` isn't `include`. Raise it (`n4`) when the learner says N4 grammar feels basic to them.",
    },
  },
  additionalProperties: false,
} as const;

const DESCRIPTION = [
  "Find example sentences the learner can almost fully read: everything in them is known except the target and " +
    "at most `maxUnknown − 1` other parts. **TripTap is the engine and you are the presenter:** present the " +
    "sentences it returns, in its order, and explain each one's `newParts`. Never add sentences of your own or " +
    "relax the filter; when a quota falls short, say so from `shortfall`.",
  "",
  "- Candidates come from Renshuu and Tatoeba (live search), the learner's sentence bank, and AI-lesson " +
    "sentences only as a last-resort fill (`fallback: true`). The learner's own written sentences are never candidates.",
  '- **`newParts`** answers "what\'s new in this sentence?": the target first (`role: "target"`), then any extra ' +
    "word or goal grammar point, each with a `span` to highlight, a `status` and a `label`. `plusN` is their count.",
  '- "Known" comes from the words the learner studies in Renshuu (any studied word counts as known; the ' +
    "candidates' unknown words are looked up there a few per call and cached, so results can improve on a repeat " +
    "call), TripTap's vocab queue (queued words are unknown), words in the learner's sentences, their study goals' " +
    "grammar points (being learned), and their easy / i+1 / hard ratings (`POST /api/study/feedback`). If the " +
    "learner says they know a flagged word, retry with `profileOverride`. If they say they **won't study** a word, " +
    "block it (`POST /api/vocab-blocklist`); it then never counts as new.",
  "- `grammar` carries the analyzer's matches for each sentence, so you needn't call analyze-sentence again. " +
    "`unvettedRules` are informational only.",
  "- A Tatoeba sentence's `license` must be shown with it.",
  "- `simple: true` marks a sentence with too little around the target to learn from (very short, or no other " +
    "word or grammar to speak of). Pass `simple=limit-one` to keep at most one such sentence, or `simple=exclude` " +
    "to drop them; `simpleSkipped` says how many were left out, and a quota they leave unmet shows in `shortfall`. " +
    "Grammar in the learner's simple baseline (`simpleGrammar`, default N5) doesn't count as \"other grammar\".",
  "",
  "Writes nothing but TripTap's cache of Renshuu lookups. **400**: bad `quota` or `profileOverride` (the message says which part). " +
    "**404**/**422**: the grammar target doesn't exist, isn't settled, or isn't linked to an analyzer rule. " +
    "**503**: the tokenizer is not ready; retry shortly. An unavailable Renshuu or Tatoeba is not an error: it " +
    "shows up in `shortfall`.",
].join("\n");

/** i+1 sentence discovery, mounted at `/api/discovery/i-plus-one`. Read-only. */
export async function discoveryRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/discovery/i-plus-one",
    {
      schema: {
        tags: ["discovery"],
        summary: "Find i+1 example sentences for a word or grammar point, with what's new in each",
        description: DESCRIPTION,
        querystring: querySchema,
      },
      config: iPlusOneDocs,
    },
    async (req, reply) => {
      try {
        return await discoverIPlusOne(req.query as IPlusOneQuery);
      } catch (err) {
        if (err instanceof DiscoveryError)
          return reply.code(err.statusCode).send({
            message: err.message,
          });
        if (err instanceof TokenizerUnavailable)
          return reply.code(503).send({
            message: err.message,
          });
        throw err;
      }
    },
  );
}
