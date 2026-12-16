/**
 * Client for the learner's own Hermes Agent, through its OpenAI-compatible API server
 * (`POST /v1/chat/completions`, Bearer `API_SERVER_KEY`; see
 * https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server). The call is stateless:
 * one user message in, the assistant's reply text out. Called server-side, so Hermes needs no CORS.
 */

import type { FetchFailure } from "@/services/http";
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

/**
 * What to tell the learner when a call to `url` fails, with the fix for the usual cause. The call is
 * made by TripTap's server, not the browser, so the URL has to be reachable from wherever the
 * middleware runs (often a Docker container, where `localhost` is the container itself), and the
 * Hermes API server listens only on 127.0.0.1 unless `API_SERVER_HOST` says otherwise.
 */
export function hermesFailureMessage(url: string, failure: FetchFailure): string {
  switch (failure.kind) {
    case "network": {
      const loopback = /^https?:\/\/(localhost|127\.|\[?::1\]?)/i.test(url);
      return (
        `Couldn't reach Hermes at ${url}: ${failure.reason}. TripTap's server makes this call, ` +
        "not your browser, so the URL must be reachable from where TripTap runs" +
        (loopback
          ? "; inside Docker, localhost is TripTap's own container, so use the Hermes machine's address instead."
          : ". Check Hermes is running and that its API server listens beyond 127.0.0.1 (set API_SERVER_HOST=0.0.0.0).")
      );
    }
    case "timeout":
      return `Hermes didn't answer within ${Math.round(failure.timeoutMs / 1000)} seconds.`;
    case "status":
      if (failure.status === 401 || failure.status === 403) {
        return `Hermes refused the API key (${failure.status}). Check the key in Settings matches its API_SERVER_KEY.`;
      }
      if (failure.status === 404) {
        return `Hermes answered 404 at ${url}. The URL in Settings should be the API server's base, such as http://host:8642.`;
      }
      return `Hermes returned an error (${failure.status}).`;
    case "json":
      return `Hermes answered with something that isn't JSON (${failure.reason}). Check the URL points at its API server.`;
  }
}

/** Send one prompt to Hermes and return its reply. */
export async function completeWithHermes(prompt: string): Promise<HermesCompleteResult> {
  const config = await getHermesConfig();
  if (!config.url || !config.apiKey) throw new HermesNotConfiguredError();

  const url = hermesChatCompletionsUrl(config.url);
  const body = await fetchJsonWithTimeout<ChatCompletionResponse>(
    url,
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
    (_message, failure) => new HermesUnavailableError(hermesFailureMessage(url, failure)),
    REQUEST_TIMEOUT_MS,
  );

  const result = readChatCompletion(body);
  if (!result) throw new HermesUnavailableError("Hermes answered with no text");
  return result;
}
