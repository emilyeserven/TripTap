// Sub-path ("base path") support for the gateway.
//
// TripTap can be served under a prefix such as `https://host/triptap/` behind a reverse proxy that
// forwards `/triptap/*` unchanged (it does not strip the prefix). `BASE_URL` names that prefix; the
// client is built with the same value so its asset and API URLs already carry it. The gateway strips
// the prefix from incoming requests and then routes exactly as it does at the root, so requests
// *without* the prefix (direct access on the container port, existing API clients) keep working.

/**
 * Normalise a `BASE_URL` value to the form the gateway compares against: a leading slash, no
 * trailing slash, and the empty string for the root. `undefined`, `""`, `"/"` and `"//"` all mean
 * the root; `"triptap"`, `"/triptap"` and `"/triptap/"` all become `"/triptap"`.
 */
export function normalizeBasePath(raw) {
  const trimmed = String(raw ?? "")
    .trim()
    .replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}` : "";
}

/**
 * Strip `basePath` from a request URL (path + optional query string). Returns the URL with the
 * prefix removed, or `null` when the URL is not under the prefix. Only a whole path segment counts:
 * `/triptap/x` matches, `/triptapfoo` does not. The bare prefix (`/triptap`) also returns
 * `null`, so it reaches the gateway's own redirect to `/triptap/`.
 */
export function stripBasePath(url, basePath) {
  if (!basePath) return null;
  if (url.startsWith(`${basePath}/`)) return url.slice(basePath.length);
  return null;
}
