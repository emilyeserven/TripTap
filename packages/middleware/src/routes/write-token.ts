import type { FastifyReply, FastifyRequest } from "fastify";

import { timingSafeEqual } from "node:crypto";

/**
 * Bearer-token gate for TripTap's outward-facing write routes (the bookmark reading-state proxy), so an
 * LLM or script on the Tailnet must present `TRIPTAP_API_TOKEN` before it can change reading state.
 *
 * Unset → the gate is open, which keeps the Tailnet-only default working with no configuration. The
 * token is read per request so rotating the env var needs no code path to re-read it, and it is never
 * echoed back or written to the study call log (which stores bodies, not headers).
 */

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** The configured write token, or null when none is set (gate open). */
export function configuredWriteToken(): string | null {
  const token = process.env.TRIPTAP_API_TOKEN?.trim();
  return token ? token : null;
}

/** The token from an `Authorization: Bearer <token>` header, or null when absent or malformed. */
export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  return match ? match[1] : null;
}

/** Constant-time comparison, so a wrong token can't be guessed byte by byte from response timing. */
export function tokensMatch(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** `onRequest` hook: a write without the right Bearer token gets 401 before its body is even validated. */
export async function requireWriteToken(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!WRITE_METHODS.has(req.method)) return;
  const expected = configuredWriteToken();
  if (!expected) return;
  const given = bearerToken(req.headers.authorization);
  if (given && tokensMatch(given, expected)) return;
  await reply
    .code(401)
    .header("WWW-Authenticate", "Bearer")
    .send({
      message: given
        ? "Invalid bearer token"
        : "Missing bearer token: send Authorization: Bearer <TRIPTAP_API_TOKEN>",
    });
}
