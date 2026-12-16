/**
 * Shared JSON-over-HTTP helper for the external-host proxy services (bookmarks, dictionary). Each
 * service maps failures to its own recoverable error type via `makeError`, so callers keep the
 * service-specific 502 semantics.
 */

/** Optional request shape for {@link fetchJsonWithTimeout} — defaults to a GET with no body. */
export interface FetchJsonOptions {
  method?: string;
  /** JSON-serializable request body; when present, sets `Content-Type: application/json`. */
  body?: unknown;
  /** Extra request headers, e.g. an `Authorization` bearer token. Merged over the defaults. */
  headers?: Record<string, string>;
}

/**
 * Which step of {@link fetchJsonWithTimeout} failed, passed to `makeError` so a service can word its
 * own advice (e.g. Hermes explains where its URL has to be reachable from). `network` is a request
 * that never got an answer (DNS, refused connection, TLS); `timeout` is the abort.
 */
export type FetchFailure =
  | { kind: "network"; reason: string }
  | { kind: "timeout"; timeoutMs: number }
  | { kind: "status"; status: number }
  | { kind: "json"; reason: string };

/** Node error codes worth translating, since undici's own message is just "fetch failed". */
const NETWORK_CODES: Record<string, string> = {
  ECONNREFUSED: "connection refused",
  ENOTFOUND: "host not found",
  EAI_AGAIN: "host lookup failed",
  ETIMEDOUT: "connection timed out",
  EHOSTUNREACH: "host unreachable",
  ENETUNREACH: "network unreachable",
  ECONNRESET: "connection reset",
};

/**
 * A readable reason for a thrown `fetch`. Node's fetch rejects with a bare `TypeError("fetch failed")`
 * and keeps the real cause (`ECONNREFUSED`, `ENOTFOUND`, a TLS error…) on `err.cause`, so read that.
 */
export function describeFetchError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause as { code?: unknown; message?: unknown } | undefined;
  const code = typeof cause?.code === "string" ? cause.code : null;
  if (code) {
    const label = NETWORK_CODES[code];
    return label ? `${label} (${code})` : code;
  }
  if (typeof cause?.message === "string" && cause.message) return cause.message;
  return err.message;
}

/**
 * `fetch` with an abort-based timeout, mapping the recoverable failure modes — a thrown request
 * (DNS/connection/timeout), a non-2xx response, and an unparsable body — to the error produced by
 * `makeError`. `hostLabel` names the upstream in messages (e.g. "Bookmarks host"). Returns the
 * parsed JSON body.
 */
export async function fetchJsonWithTimeout<T>(
  url: string,
  opts: FetchJsonOptions,
  hostLabel: string,
  makeError: (message: string, failure: FetchFailure) => Error,
  timeoutMs = 10_000,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const hasBody = opts.body !== undefined;

  let res: Response;
  try {
    res = await fetch(url, {
      signal: controller.signal,
      method: opts.method ?? (hasBody ? "POST" : "GET"),
      headers: {
        Accept: "application/json",
        ...(hasBody
          ? {
              "Content-Type": "application/json",
            }
          : {}),
        ...opts.headers,
      },
      ...(hasBody
        ? {
            body: JSON.stringify(opts.body),
          }
        : {}),
    });
  } catch (err) {
    if (controller.signal.aborted) {
      throw makeError(`${hostLabel} timed out after ${Math.round(timeoutMs / 1000)}s`, {
        kind: "timeout",
        timeoutMs,
      });
    }
    const reason = describeFetchError(err);
    throw makeError(`${hostLabel} unreachable: ${reason}`, {
      kind: "network",
      reason,
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!res.ok) {
    throw makeError(`${hostLabel} returned ${res.status}`, {
      kind: "status",
      status: res.status,
    });
  }

  try {
    return (await res.json()) as T;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw makeError(`${hostLabel} returned invalid JSON: ${reason}`, {
      kind: "json",
      reason,
    });
  }
}
