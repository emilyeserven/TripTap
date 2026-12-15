import type { FastifyRequest } from "fastify";

/**
 * The public sub-path this request was served under, e.g. `/triptap`, or `""` at the root.
 *
 * When TripTap is deployed under a base path (`BASE_URL`), the gateway strips the prefix before
 * proxying and passes it on in `X-Forwarded-Prefix` (dropping any client-supplied value), so the
 * middleware keeps routing at `/api` and `/docs` but can still build links that work from outside:
 * Swagger's `servers` entry and the absolute URLs handed to LLM clients. Anything that isn't a plain
 * path is ignored.
 */
export function forwardedPrefix(req: FastifyRequest): string {
  const raw = String(req.headers["x-forwarded-prefix"] ?? "")
    .split(",")[0]
    .trim();
  if (!/^\/[\w\-./~]*$/.test(raw) || raw.startsWith("//") || raw.includes("..")) return "";
  return raw.replace(/\/+$/, "");
}
