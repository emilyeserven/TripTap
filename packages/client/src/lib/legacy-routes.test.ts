import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { currentPagePath, RENAMED_ROUTE_PREFIXES, resolveLegacyRoute } from "@sentence-bank/types";
import { describe, expect, it } from "vitest";

const at = (pathname: string, search: Record<string, string> = {}) =>
  resolveLegacyRoute({
    pathname,
    search,
  });

/** Every URL the generated route tree serves, without trailing slashes. */
const routePaths = (() => {
  const src = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const gen = readFileSync(resolve(src, "routeTree.gen.ts"), "utf8");
  const block = /export interface FileRoutesByFullPath \{([\s\S]*?)\n\}/.exec(gen)?.[1] ?? "";
  return [...block.matchAll(/^\s*'([^']+)':/gm)]
    .map(m => m[1] ?? "")
    .map(p => (p.length > 1 ? p.replace(/\/$/, "") : p));
})();

describe("resolveLegacyRoute", () => {
  it("leaves current addresses alone", () => {
    for (const path of [
      "/",
      "/library",
      "/tutor-lessons/abc",
      "/sentences",
      "/shadowing-sessions/new",
    ]) {
      expect(at(path), path).toBeNull();
    }
  });

  it("renames a whole family, keeping the rest of the path and the query", () => {
    expect(
      at("/lessons/abc/edit", {
        from: "x",
      }),
    ).toEqual({
      pathname: "/tutor-lessons/abc/edit",
      search: {
        from: "x",
      },
    });
    expect(at("/collections")?.pathname).toBe("/library");
    expect(at("/sources/abc")?.pathname).toBe("/origins/abc");
    expect(at("/corrections/triage")?.pathname).toBe("/mistake-review/triage");
    expect(at("/grammar-notes/abc")?.pathname).toBe("/grammar/abc");
    expect(at("/question-sheets/abc")?.pathname).toBe("/exercises/abc");
    expect(at("/answer-sheets/abc")?.pathname).toBe("/attempts/abc");
    expect(at("/shadowing/new")?.pathname).toBe("/shadowing-sessions/new");
    expect(at("/shadowing-lists/abc")?.pathname).toBe("/sentence-lists/abc");
  });

  it("only renames the first segment", () => {
    expect(at("/tutors/lessons")).toBeNull();
    expect(at("/ai-lessons/abc")).toBeNull();
  });

  it("ignores a trailing slash", () => {
    expect(at("/lessons/")?.pathname).toBe("/tutor-lessons");
    expect(at("/start/")?.pathname).toBe("/");
  });

  it("sends old list pages to the tab or view they became", () => {
    expect(at("/start")).toEqual({
      pathname: "/",
      search: {},
    });
    expect(at("/question-sheets")).toEqual({
      pathname: "/exercises",
      search: {
        tab: "questions",
      },
    });
    expect(at("/answer-sheets")?.search).toEqual({
      tab: "answers",
    });
    expect(at("/practice")).toEqual({
      pathname: "/sentences",
      search: {
        view: "practice",
      },
    });
    expect(at("/practice/new")?.search).toEqual({
      kind: "practice",
    });
  });

  it("keeps a filter the old link carried", () => {
    expect(
      at("/my-sentences", {
        needsCorrection: "true",
      }),
    ).toEqual({
      pathname: "/sentences",
      search: {
        needsCorrection: "true",
        view: "mine",
      },
    });
  });

  it("maps retired detail pages onto the sentence's own page", () => {
    expect(at("/my-sentences/abc/edit")?.pathname).toBe("/sentences/abc/edit");
    expect(at("/practice/abc")?.pathname).toBe("/sentences/abc");
    expect(at("/practice/import")?.pathname).toBe("/sentences/import");
  });

  it("exposes the bare-path form", () => {
    expect(currentPagePath("/drill-sessions/new")).toBe("/drill-log/new");
    expect(currentPagePath("/kanji")).toBe("/kanji");
  });
});

describe("the legacy table against the real routes", () => {
  const firstSegments = new Set(routePaths.map(p => p.split("/")[1] ?? ""));

  it("reads the generated route tree", () => {
    expect(routePaths.length).toBeGreaterThan(50);
  });

  it("never shadows a live route with an old name", () => {
    // A prefix in the table is rewritten before matching, so a real route under it would be unreachable.
    const shadowed = RENAMED_ROUTE_PREFIXES.map(([old]) => old).filter(old =>
      firstSegments.has(old),
    );
    expect(shadowed).toEqual([]);
  });

  it("only points at routes that exist", () => {
    const missing = RENAMED_ROUTE_PREFIXES.map(([, next]) => next).filter(
      next => !firstSegments.has(next),
    );
    expect(missing).toEqual([]);
  });
});
