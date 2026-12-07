/**
 * The sub-path TripTap is served under, without a trailing slash: `""` at the root, `"/triptap"` when
 * built with `BASE_URL=/triptap`. Vite bakes it in as `import.meta.env.BASE_URL` (always with a
 * trailing slash, `"/"` at the root).
 *
 * Router links don't need this — the router's `basepath` adds it. Use {@link withBasePath} for every
 * other root-relative URL the browser fetches or navigates to: API calls, media `src`s, plain `<a>`s.
 */
export const BASE_PATH = import.meta.env.BASE_URL.replace(/\/+$/, "");

/**
 * Prefix a root-relative path (`/api/sentences`) with the base path (`/triptap/api/sentences`).
 * Anything else (an absolute `https://` URL, a protocol-relative `//host`, a relative path, a
 * `blob:`/`data:` URL) is returned unchanged, as is everything at the root.
 */
export function withBasePath(path: string, basePath: string = BASE_PATH): string {
  if (!basePath || !path.startsWith("/") || path.startsWith("//")) return path;
  return `${basePath}${path}`;
}

/**
 * The inverse of {@link withBasePath} for a browser pathname: `/triptap/sentences` → `/sentences`.
 * A pathname outside the base path is returned unchanged; `/triptapfoo` is not inside `/triptap`.
 */
export function stripBasePath(pathname: string, basePath: string = BASE_PATH): string {
  if (!basePath) return pathname;
  if (pathname === basePath) return "/";
  return pathname.startsWith(`${basePath}/`) ? pathname.slice(basePath.length) : pathname;
}
