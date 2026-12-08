import type { StudyFeedbackInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { FEEDBACK_DIFFICULTIES } from "@sentence-bank/types";

import { feedbackListDocs, feedbackResultDocs } from "@/routes/schemas/study-feedback-docs";
import { TokenizerUnavailable } from "@/services/grammar-analysis";
import {
  listStudyFeedback,
  recordStudyFeedback,
  StudyFeedbackError,
} from "@/services/study-feedback";

const unitSchema = {
  oneOf: [
    {
      type: "object",
      required: ["kind", "lemma"],
      properties: {
        kind: {
          const: "vocab",
        },
        lemma: {
          type: "string",
          minLength: 1,
          maxLength: 100,
        },
      },
      additionalProperties: false,
    },
    {
      type: "object",
      required: ["kind", "grammarPointId"],
      properties: {
        kind: {
          const: "grammar",
        },
        grammarPointId: {
          type: "string",
          format: "uuid",
        },
      },
      additionalProperties: false,
    },
  ],
} as const;

const feedbackBody = {
  type: "object",
  required: ["text", "difficulty"],
  properties: {
    text: {
      type: "string",
      minLength: 1,
      maxLength: 500,
      pattern: "\\S",
      description: "The sentence as the learner saw it (a discovery result's `text`).",
    },
    ref: {
      type: "object",
      required: ["source"],
      properties: {
        source: {
          type: "string",
          enum: ["renshuu", "tatoeba", "bank", "ai-lesson"],
        },
        externalId: {
          type: "string",
          maxLength: 100,
        },
        id: {
          type: "string",
          maxLength: 100,
        },
      },
      additionalProperties: false,
      description: "Where the sentence lives: pass a discovery result's `ref` unchanged.",
    },
    difficulty: {
      type: "string",
      enum: FEEDBACK_DIFFICULTIES,
      description:
        "`easy` (understood without effort), `i+1` (just right: one new thing) or `hard` (too much new).",
    },
    target: {
      ...unitSchema,
      description:
        "What the sentence practised: a discovery result's `target` part's `unit`. Optional.",
    },
    grammarPointId: {
      type: "string",
      format: "uuid",
      description: "Shorthand for a grammar target. Must be a settled grammar point.",
    },
  },
  additionalProperties: false,
} as const;

const FEEDBACK_DESCRIPTION = [
  "Record how a sentence felt to the learner, after they tell you. **Write only when the learner rated it**; " +
    'translate what they said ("too easy", "perfect", "lost me") into `easy`, `i+1` or `hard`, and pass the ' +
    "discovery result's `text`, `ref` and target `unit` unchanged.",
  "",
  "The rating nudges mastery, which the next `GET /api/discovery/i-plus-one` uses: the target moves toward 0.9 " +
    "(easy), 0.6 (i+1) or 0.3 (hard); on easy the sentence's other words and grammar move slightly toward known; " +
    "on hard the least-known other part is **blamed** (pulled toward 0.5 if it was above). 0.7 and up counts as known.",
  "",
  "Tell the learner what moved, from `changes`. If `suggestQueue` is not empty, **offer** to queue those words; " +
    "queue only if they agree (`POST /api/vocab/offer`). If they say they won't study one, block it instead " +
    "(`POST /api/vocab-blocklist`), so it is never suggested or counted again. Nothing is written to Renshuu. **400**: a target word not in the sentence, or a " +
    "grammar point that is missing or not settled.",
].join("\n");

/** Study feedback behind the i+1 profile. */
export async function studyFeedbackRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/api/study/feedback",
    {
      schema: {
        tags: ["discovery"],
        summary: "Rate a sentence easy / i+1 / hard, updating the learner's mastery",
        description: FEEDBACK_DESCRIPTION,
        body: feedbackBody,
      },
      config: feedbackResultDocs,
    },
    async (req, reply) => {
      try {
        return reply.code(201).send(await recordStudyFeedback(req.body as StudyFeedbackInput));
      } catch (err) {
        if (err instanceof StudyFeedbackError)
          return reply.code(400).send({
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

  app.get(
    "/api/study/feedback",
    {
      schema: {
        tags: ["discovery"],
        summary: "Recent sentence ratings, newest first",
        description:
          "Read-only: the learner's recent easy / i+1 / hard ratings with the units each sentence held. " +
          "Default `limit` 20.",
        querystring: {
          type: "object",
          properties: {
            limit: {
              type: "integer",
              minimum: 1,
              maximum: 200,
              description: "How many to return (default 20).",
            },
          },
          additionalProperties: false,
        },
      },
      config: feedbackListDocs,
    },
    async req => listStudyFeedback((req.query as { limit?: number }).limit),
  );
}
