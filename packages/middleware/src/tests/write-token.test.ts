import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { buildApp } from "@/app";
import { bearerToken, tokensMatch } from "@/routes/write-token";

const TOKEN = "test-token-not-real";

afterEach(() => {
  delete process.env.TRIPTAP_API_TOKEN;
});

async function inject(method: "GET" | "PATCH" | "PUT", url: string, payload?: Record<string, unknown>, authorization?: string) {
  const app = await buildApp();
  const res = await app.inject({
    method,
    url,
    ...(payload
      ? {
        payload,
      }
      : {}),
    ...(authorization
      ? {
        headers: {
          authorization,
        },
      }
      : {}),
  });
  await app.close();
  return res;
}

test("bearerToken reads only a well-formed Bearer header", () => {
  assert.equal(bearerToken("Bearer abc"), "abc");
  assert.equal(bearerToken("bearer abc"), "abc");
  assert.equal(bearerToken("Basic abc"), null);
  assert.equal(bearerToken("Bearer"), null);
  assert.equal(bearerToken(undefined), null);
});

test("tokensMatch compares exactly, whatever the lengths", () => {
  assert.equal(tokensMatch("abc", "abc"), true);
  assert.equal(tokensMatch("abd", "abc"), false);
  assert.equal(tokensMatch("ab", "abc"), false);
});

test("with a token configured, reading-state writes without it are refused with 401", async () => {
  process.env.TRIPTAP_API_TOKEN = TOKEN;
  const writes: [method: "PATCH" | "PUT", url: string, body: Record<string, unknown>][] = [
    ["PATCH", "/api/bookmarks/bk1/sections/ch15", {
      completed: true,
    }],
    ["PATCH", "/api/bookmarks/bk1/sections", {
      upTo: "ch15",
    }],
    ["PUT", "/api/bookmarks/bk1/progress/progress", {
      current: 3,
      total: 10,
    }],
    ["PUT", "/api/bookmarks/bk1/choices/content-status", {
      values: ["reading"],
    }],
  ];
  for (const [method, url, body] of writes) {
    const missing = await inject(method, url, body);
    assert.equal(missing.statusCode, 401, `${method} ${url} without a token`);
    assert.match(missing.json().message, /Missing bearer token/);
    assert.equal(missing.headers["www-authenticate"], "Bearer");
    const wrong = await inject(method, url, body, "Bearer nope");
    assert.equal(wrong.statusCode, 401, `${method} ${url} with a wrong token`);
    assert.equal(wrong.json().message, "Invalid bearer token");
  }
});

test("the token gate runs before body validation, and a valid token reaches validation", async () => {
  process.env.TRIPTAP_API_TOKEN = TOKEN;
  assert.equal((await inject("PATCH", "/api/bookmarks/bk1/sections/ch15", {})).statusCode, 401);
  assert.equal((await inject("PATCH", "/api/bookmarks/bk1/sections/ch15", {}, `Bearer ${TOKEN}`)).statusCode, 400);
});

test("reads stay open, and writes are open when no token is configured", async () => {
  process.env.TRIPTAP_API_TOKEN = TOKEN;
  assert.notEqual((await inject("GET", "/api/bookmarks/bk1/reading")).statusCode, 401);
  delete process.env.TRIPTAP_API_TOKEN;
  assert.equal((await inject("PATCH", "/api/bookmarks/bk1/sections/ch15", {})).statusCode, 400);
});

test("the gate covers only the reading-state proxy, not the rest of the API", async () => {
  process.env.TRIPTAP_API_TOKEN = TOKEN;
  assert.equal((await inject("PATCH", "/api/settings/study", {
    publicBaseUrl: ["x", "y"],
  })).statusCode, 400);
});
