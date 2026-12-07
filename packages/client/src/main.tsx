import { StrictMode } from "react";

import { resolveLegacyRoute } from "@sentence-bank/types";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";

import { stripBasePath, withBasePath } from "./lib/base-path";
import { queryClient } from "./lib/queryClient";
import { routeTree } from "./routeTree.gen";
import "./index.css";

/**
 * The current browser address when it shows an old one, else null. The legacy table holds app paths
 * (`/practice`), so the base path (`/triptap`) is taken off before the lookup and put back after.
 */
function currentHrefForLegacyLocation(): string | null {
  const url = new URL(globalThis.location.href);
  const current = resolveLegacyRoute({
    pathname: stripBasePath(url.pathname),
    search: Object.fromEntries(url.searchParams),
  });
  if (!current) return null;
  const query = new URLSearchParams(current.search).toString();
  return `${withBasePath(current.pathname)}${query ? `?${query}` : ""}${url.hash}`;
}

// A bookmark or installed-app shortcut to an old address: fix the address bar before the router
// reads it, so the page never shows a URL that no longer names anything.
const initialHref = currentHrefForLegacyLocation();
if (initialHref) globalThis.history.replaceState(globalThis.history.state, "", initialHref);

const router = createRouter({
  routeTree,
  // Serve under the build's sub-path (`BASE_URL`, e.g. `/triptap/`); `/` at the root. The router
  // strips it before `rewrite.input` runs and adds it back to every link and navigation.
  basepath: import.meta.env.BASE_URL,
  // Old page addresses (bookmarks, stored plan items, links handed to the LLM) are mapped to the
  // current ones before a route is matched, so no redirect stub routes are needed.
  rewrite: {
    input: ({
      url,
    }) => {
      const current = resolveLegacyRoute({
        pathname: url.pathname,
        search: Object.fromEntries(url.searchParams),
      });
      if (!current) return undefined;
      url.pathname = current.pathname;
      url.search = new URLSearchParams(current.search).toString();
      return url;
    },
  },
  context: {
    queryClient,
  },
  defaultPreload: "intent",
});

// The same for an in-app link that still carries an old path (a plan item stored before the rename):
// `rewrite.input` already rendered the right page, this corrects the address it is shown under.
router.subscribe("onResolved", () => {
  const href = currentHrefForLegacyLocation();
  if (href) router.history.replace(href);
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element #root not found");

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);

// Dynamic import keeps the `virtual:pwa-register` module out of the dev and test module graphs.
if (import.meta.env.PROD) {
  void import("./lib/registerPwa").then(m => m.registerPwa());
}
