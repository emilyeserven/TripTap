import type { Theme } from "@sentence-bank/types";

import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveThemes } from "@sentence-bank/types";

import { buildApp } from "@/app";

// Route tests use Fastify's `inject` and JSON-schema validation, so they run without a live database.

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

async function send(method: "POST" | "GET" | "PATCH", url: string, payload?: object) {
  const app = await buildApp();
  const res = await app.inject({
    method,
    url,
    payload,
  });
  await app.close();
  return res;
}

test("POST /api/themes rejects a missing or empty name", async () => {
  assert.equal((await send("POST", "/api/themes", {})).statusCode, 400);
  assert.equal(
    (
      await send("POST", "/api/themes", {
        name: "",
      })
    ).statusCode,
    400,
  );
});

test("POST /api/themes accepts a valid payload", async () => {
  assert.notEqual(
    (
      await send("POST", "/api/themes", {
        name: "Travel",
      })
    ).statusCode,
    400,
  );
});

test("theme routes reject a non-uuid id", async () => {
  assert.equal((await send("GET", "/api/themes/not-a-uuid")).statusCode, 400);
  assert.equal(
    (
      await send("PATCH", "/api/themes/not-a-uuid", {
        name: "x",
      })
    ).statusCode,
    400,
  );
});

test("POST /api/sentences takes themeIds as uuids only", async () => {
  const base = {
    text: "駅はどこですか。",
    language: "ja",
  };
  assert.equal(
    (
      await send("POST", "/api/sentences", {
        ...base,
        themeIds: ["travel"],
      })
    ).statusCode,
    400,
  );
  assert.notEqual(
    (
      await send("POST", "/api/sentences", {
        ...base,
        themeIds: [A],
      })
    ).statusCode,
    400,
  );
  assert.notEqual(
    (
      await send("POST", "/api/sentences", {
        ...base,
        themeIds: null,
      })
    ).statusCode,
    400,
  );
});

test("resolveThemes drops ids whose theme was deleted", () => {
  const themes: Theme[] = [
    {
      id: A,
      name: "Food",
      createdAt: "",
      updatedAt: "",
    },
  ];
  assert.deepEqual(
    resolveThemes(themes, [B, A]).map(t => t.name),
    ["Food"],
  );
  assert.deepEqual(resolveThemes(themes, null), []);
});
