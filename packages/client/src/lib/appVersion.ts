import { BASE_PATH } from "@/lib/base-path";

/**
 * Service-worker-free update detection. Vite emits exactly one hashed entry bundle
 * (`<script type="module" crossorigin src="<base>/assets/index-<hash>.js">`) per build, so comparing the
 * bundle the running app booted from against the one the server currently advertises tells us whether
 * a newer build has been deployed — without needing a service worker (which can't register on the
 * plain-HTTP LAN origins TripTap is self-hosted on).
 */

/** The entry bundle's URL prefix: `/assets/` at the root, `/triptap/assets/` under a base path. */
function assetsPrefix(basePath: string): string {
  return `${basePath}/assets/`;
}

/** The hashed entry bundle this running app booted from, read from its own DOM. */
export function getLoadedEntry(
  doc: Document = document,
  basePath: string = BASE_PATH,
): string | null {
  return (
    doc
      .querySelector(`script[type="module"][src^="${assetsPrefix(basePath)}"]`)
      ?.getAttribute("src") ?? null
  );
}

/** Extract the entry bundle src from a served index.html. */
export function parseEntryFromHtml(html: string, basePath: string = BASE_PATH): string | null {
  const prefix = assetsPrefix(basePath).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return (
    new RegExp(`<script[^>]*type="module"[^>]*src="(${prefix}[^"]+\\.js)"`).exec(html)?.[1] ?? null
  );
}

/** Fetch the currently-deployed index.html and return its entry bundle src. */
export async function fetchDeployedEntry(): Promise<string | null> {
  const html = await fetch(import.meta.env.BASE_URL, {
    cache: "no-store",
  }).then(r => (r.ok ? r.text() : ""));
  return parseEntryFromHtml(html);
}
