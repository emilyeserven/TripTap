/**
 * Old page addresses, mapped to where each page lives now.
 *
 * Page URLs were renamed to match the UI's glossary (`/collections` → `/library`, `/lessons` →
 * `/tutor-lessons`, …), and several earlier merges had already retired whole route families
 * (`/my-sentences`, `/practice`, `/shadowing-lists`). Rather than one redirect stub file per old
 * route, every old address is described once here and applied by the router's `rewrite.input`
 * (`client/src/main.tsx`) before it matches a route. Bookmarks, the installed PWA's history, plan
 * items stored with an old `to`, and links the LLM study API handed out earlier all keep working.
 *
 * Pure and framework-free so it is unit-testable and so the API side can normalize a stored path
 * with the same table. **When a page URL is renamed again, add the old prefix here** instead of
 * leaving a stub route behind.
 */

/** A page address split the way the rules need it. */
export interface PageLocation {
  pathname: string;
  /** Query parameters; rules may add to them (e.g. the tab an old list page became). */
  search: Record<string, string>;
}

/**
 * Whole route families that were renamed: `[old first segment, new first segment]`. Everything under
 * the old prefix moves with it (`/lessons/abc/edit` → `/tutor-lessons/abc/edit`).
 */
export const RENAMED_ROUTE_PREFIXES: readonly (readonly [string, string])[] = [
  ["collections", "library"],
  ["find-resource", "library"],
  ["sources", "origins"],
  ["attention", "inbox"],
  ["corrections", "mistake-review"],
  ["lessons", "tutor-lessons"],
  ["drill-sessions", "drill-log"],
  ["shadowing", "shadowing-sessions"],
  ["shadowing-lists", "sentence-lists"],
  ["study-log", "llm-log"],
  ["grammar-notes", "grammar"],
  ["question-sheets", "exercises"],
  ["answer-sheets", "attempts"],
  ["book-exercises", "exercises"],
  ["vocab", "vocabulary"],
  // My Sentences and Breakdowns became views of the one Sentences page; their detail and edit pages
  // are the sentence's own (same id).
  ["my-sentences", "sentences"],
  ["practice", "sentences"],
];

/**
 * Exact old addresses whose new home needs more than a prefix swap: a list page that became a tab
 * or a view of another page. Checked before the prefix table. `search` is merged over the incoming
 * query, so a filter the old link carried (`?needsCorrection=true`) survives.
 */
const EXACT_LEGACY_ROUTES: Readonly<Record<string, PageLocation>> = {
  "/start": {
    pathname: "/",
    search: {},
  },
  "/question-sheets": {
    pathname: "/exercises",
    search: {
      tab: "questions",
    },
  },
  "/answer-sheets": {
    pathname: "/exercises",
    search: {
      tab: "answers",
    },
  },
  "/my-sentences": {
    pathname: "/sentences",
    search: {
      view: "mine",
    },
  },
  "/my-sentences/new": {
    pathname: "/sentences/new",
    search: {
      kind: "mine",
    },
  },
  // `/practice` is still the address the Today ranker hands out for "do a practice pass".
  "/practice": {
    pathname: "/sentences",
    search: {
      view: "practice",
    },
  },
  "/practice/new": {
    pathname: "/sentences/new",
    search: {
      kind: "practice",
    },
  },
};

const PREFIX_MAP = new Map(RENAMED_ROUTE_PREFIXES);

/**
 * Where an old page address lives now, or null when the address is already current. Trailing
 * slashes are ignored. Only the first path segment is ever renamed, so an id that happens to equal
 * an old name (`/tutors/lessons`) is left alone.
 */
export function resolveLegacyRoute(location: PageLocation): PageLocation | null {
  const pathname =
    location.pathname.length > 1 ? location.pathname.replace(/\/+$/, "") : location.pathname;

  const exact = EXACT_LEGACY_ROUTES[pathname];
  if (exact) {
    return {
      pathname: exact.pathname,
      search: {
        ...location.search,
        ...exact.search,
      },
    };
  }

  const [, first = "", ...rest] = pathname.split("/");
  const renamed = PREFIX_MAP.get(first);
  if (!renamed) return null;
  return {
    pathname: `/${[renamed, ...rest].join("/")}`,
    search: location.search,
  };
}

/** {@link resolveLegacyRoute} for a bare path: the current path for an old one, else the input. */
export function currentPagePath(pathname: string): string {
  return (
    resolveLegacyRoute({
      pathname,
      search: {},
    })?.pathname ?? pathname
  );
}
