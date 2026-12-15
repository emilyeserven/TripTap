/**
 * Client for the learner's own Hermes Agent, through its OpenAI-compatible API server
 * (`POST /v1/chat/completions`, Bearer `API_SERVER_KEY`; see
 * https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server). The call is stateless:
 * one user message in, the assistant's reply text out. Called server-side, so Hermes needs no CORS.
 */

import type { HermesCompleteResult } from "@sentence-bank/types";

import { HERMES_DEFAULT_MODEL, hermesChatCompletionsUrl } from "@sentence-bank/types";

import { fetchJsonWithTimeout } from "@/services/http";
import { getHermesConfig } from "@/services/settings";
import { UpstreamNotConfiguredError, UpstreamUnavailableError } from "@/services/upstream-errors";

/** No Hermes URL or key is configured. Surfaced as HTTP 503. */
export class HermesNotConfiguredError extends UpstreamNotConfiguredError {
  constructor(message = "No Hermes gateway configured. Add its URL and key on the Settings page.") {
    super(message);
    this.name = "HermesNotConfiguredError";
  }
}

/** Hermes was unreachable, timed out, refused the key, or answered with no text. HTTP 502. */
export class HermesUnavailableError extends UpstreamUnavailableError {
  constructor(message: string) {
    super(message);
    this.name = "HermesUnavailableError";
  }
}

/**
 * An agent run can use tools and take a while. Kept under the gateway proxy's 300 s upstream timeout
 * (undici's default headers timeout) so the learner gets this service's message, not a bare 502.
 */
const REQUEST_TIMEOUT_MS = 240_000;

/** The parts of a chat-completions answer this client reads. */
interface ChatCompletionResponse {
  model?: unknown;
  choices?: { message?: { content?: unknown } }[];
}

/** The assistant's text from a chat-completions answer, or null when there is none. */
export function readChatCompletion(
  body: ChatCompletionResponse | null | undefined,
): HermesCompleteResult | null {
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim() === "") return null;
  return {
    content,
    model: typeof body?.model === "string" ? body.model : null,
  };
}

/** Send one prompt to Hermes and return its reply. */
export async function completeWithHermes(prompt: string): Promise<HermesCompleteResult> {
  const config = await getHermesConfig();
  if (!config.url || !config.apiKey) throw new HermesNotConfiguredError();

  const body = await fetchJsonWithTimeout<ChatCompletionResponse>(
    hermesChatCompletionsUrl(config.url),
    {
      body: {
        model: config.model || HERMES_DEFAULT_MODEL,
        messages: [
          {
            role: "user",
            content: prompt,
          },
        ],
        stream: false,
      },
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
      },
    },
    "Hermes",
    message => new HermesUnavailableError(message),
    REQUEST_TIMEOUT_MS,
  );

  const result = readChatCompletion(body);
  if (!result) throw new HermesUnavailableError("Hermes answered with no text");
  return result;
}
