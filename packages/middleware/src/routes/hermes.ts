import type { HermesCompleteInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { errorResponse, nullableStr, obj, str } from "@/routes/schemas/docs";
import { handleUpstreamError } from "@/routes/upstream-errors";
import { completeWithHermes } from "@/services/hermes";

const completeBody = {
  type: "object",
  additionalProperties: false,
  required: ["prompt"],
  properties: {
    prompt: {
      type: "string",
      minLength: 1,
      maxLength: 200_000,
      description: "The whole prompt, sent to Hermes as one user message.",
    },
  },
} as const;

/** Run prompts through the learner's optional Hermes gateway, mounted under `/api/hermes`. */
export async function hermesRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/api/hermes/complete",
    {
      schema: {
        tags: ["hermes"],
        summary: "Run a prompt through the Hermes gateway",
        description:
          "Sends the prompt to the configured Hermes Agent API server (`/v1/chat/completions`) and " +
          "returns its reply text. Writes nothing in TripTap: callers parse the reply themselves (the tutor-lesson " +
          "import shows it in the same review dialog as a pasted answer). 503 when Hermes isn't configured " +
          "(Settings), 502 when it fails or times out (4 minutes).",
        body: completeBody,
      },
      config: {
        docResponses: {
          200: obj("The reply.", {
            content: str("The assistant's reply text."),
            model: nullableStr("The model Hermes reported, or null."),
          }),
          502: errorResponse("Hermes failed, timed out or answered with no text."),
          503: errorResponse("No Hermes URL or key is configured."),
        },
      },
    },
    async (req, reply) => {
      try {
        return await completeWithHermes((req.body as HermesCompleteInput).prompt);
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );
}
