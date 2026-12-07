import { describe, expect, it } from "vitest";

import { getLoadedEntry, parseEntryFromHtml } from "./appVersion";

describe("parseEntryFromHtml", () => {
  it("extracts the hashed entry bundle from a vite index.html", () => {
    const html = `<!doctype html><html><head>
      <link rel="modulepreload" href="/assets/vendor-abc123.js" />
      <script type="module" crossorigin src="/assets/index-BJHdKyao.js"></script>
    </head><body><div id="root"></div></body></html>`;
    expect(parseEntryFromHtml(html)).toBe("/assets/index-BJHdKyao.js");
  });

  it("returns null when no module entry script is present", () => {
    expect(parseEntryFromHtml("<html><head></head><body></body></html>")).toBeNull();
  });

  it("returns null for an empty response", () => {
    expect(parseEntryFromHtml("")).toBeNull();
  });

  it("reads the entry under a base path and ignores a root-path one", () => {
    const html = "<script type=\"module\" crossorigin src=\"/triptap/assets/index-X1.js\"></script>";
    expect(parseEntryFromHtml(html, "/triptap")).toBe("/triptap/assets/index-X1.js");
    expect(parseEntryFromHtml(html)).toBeNull();
  });
});

describe("getLoadedEntry", () => {
  it("finds the booted entry script under the base path", () => {
    const doc = document.implementation.createHTMLDocument();
    doc.head.innerHTML = "<script type=\"module\" src=\"/triptap/assets/index-X1.js\"></script>";
    expect(getLoadedEntry(doc, "/triptap")).toBe("/triptap/assets/index-X1.js");
    expect(getLoadedEntry(doc)).toBeNull();
  });
});
