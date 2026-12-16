/**
 * The optional Hermes gateway: the learner's own Hermes Agent, reached through its OpenAI-compatible
 * API server (`POST <url>/v1/chat/completions`, `Authorization: Bearer <API_SERVER_KEY>`). When it is
 * set, prompts the app builds for copy-paste (e.g. the tutor-lesson import) can also be run with one
 * click; the answer goes through the same parse + review path as a pasted one.
 *
 * The URL is the API server's base: `http://host:8642`, or a multiplexed profile's prefix
 * `http://host:8642/p/<profile>`. A trailing `/v1` is tolerated.
 */

import type { SecretState } from "./index.js";

/** `GET /api/settings/hermes`. The key is masked. */
export interface HermesSettings {
  /** The API server's base URL, or null when Hermes isn't set up. */
  url: string | null;
  /** The `model` sent with each request (Hermes ignores it unless configured otherwise); null = `hermes-agent`. */
  model: string | null;
  /** The `API_SERVER_KEY`, masked. */
  apiKey: SecretState;
  /** True when both a URL and a key are set, so the run buttons can show. */
  configured: boolean;
}

/**
 * `PATCH /api/settings/hermes`. Each field is tri-state: omitted leaves it unchanged, `""`/`null`
 * clears it, any other string replaces it.
 */
export interface UpdateHermesSettingsInput {
  url?: string | null;
  model?: string | null;
  apiKey?: string | null;
}

/** `POST /api/hermes/complete` body. */
export interface HermesCompleteInput {
  prompt: string;
}

/** `POST /api/hermes/complete` answer: the assistant's reply text. */
export interface HermesCompleteResult {
  content: string;
  /** The model Hermes reported answering with. */
  model: string | null;
}

/** The default `model` value: the default Hermes agent's advertised name. */
export const HERMES_DEFAULT_MODEL = "hermes-agent";

/**
 * The chat-completions URL for a configured base. Strips trailing slashes and a trailing `/v1` (people
 * paste either form), assumes `http://` when no scheme was typed (`pi:8642`), then appends
 * `/v1/chat/completions`.
 */
export function hermesChatCompletionsUrl(base: string): string {
  const trimmed = base.trim().replace(/\/+$/, "").replace(/\/v1$/, "");
  const root = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return `${root}/v1/chat/completions`;
}
