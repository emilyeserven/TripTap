import { describe, expect, it } from "vitest";

import { BASE_PATH, stripBasePath, withBasePath } from "./base-path";

describe("BASE_PATH", () => {
  it("is empty for a root build (the test environment)", () => {
    expect(BASE_PATH).toBe("");
  });
});

describe("withBasePath", () => {
  it("leaves every path alone at the root", () => {
    expect(withBasePath("/api/sentences")).toBe("/api/sentences");
    expect(withBasePath("/api/sentences", "")).toBe("/api/sentences");
  });

  it("prefixes root-relative paths under a base path", () => {
    expect(withBasePath("/api/sentences", "/triptap")).toBe("/triptap/api/sentences");
    expect(withBasePath("/", "/triptap")).toBe("/triptap/");
  });

  it("never prefixes absolute, protocol-relative or relative URLs", () => {
    for (const url of [
      "https://example.com/api",
      "//cdn.example.com/x",
      "assets/x.png",
      "blob:abc",
      "data:,x",
    ]) {
      expect(withBasePath(url, "/triptap")).toBe(url);
    }
  });
});

describe("stripBasePath", () => {
  it("removes a whole leading segment only", () => {
    expect(stripBasePath("/triptap/sentences", "/triptap")).toBe("/sentences");
    expect(stripBasePath("/triptap/", "/triptap")).toBe("/");
    expect(stripBasePath("/triptap", "/triptap")).toBe("/");
    expect(stripBasePath("/triptapfoo", "/triptap")).toBe("/triptapfoo");
    expect(stripBasePath("/sentences", "")).toBe("/sentences");
  });
});
