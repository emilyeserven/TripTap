import type { FastifyRequest } from "fastify";

import assert from "node:assert/strict";
import { test } from "node:test";

import { buildApp } from "@/app";
import { forwardedPrefix } from "@/routes/forwarded-prefix";

const withPrefix = (value?: string) =>
  ({
    headers:
      value === undefined
        ? {}
        : {
            "x-forwarded-prefix": value,
          },
  }) as unknown as FastifyRequest;

test("forwardedPrefix reads the gateway's stripped sub-path", () => {
  assert.equal(forwardedPrefix(withPrefix()), "");
  assert.equal(forwardedPrefix(withPrefix("/triptap")), "/triptap");
  assert.equal(forwardedPrefix(withPrefix("/triptap/")), "/triptap");
  assert.equal(forwardedPrefix(withPrefix("/a/b, /c")), "/a/b");
});

test("forwardedPrefix ignores anything that isn't a plain path", () => {
  for (const value of [
    "",
    "triptap",
    "https://evil.example",
    "//evil.example",
    "/a/../b",
    "/a b",
    '/a"><script>',
  ]) {
    assert.equal(forwardedPrefix(withPrefix(value)), "", value);
  }
});

test("the OpenAPI document points Try it out at the forwarded prefix", async () => {
  const app = await buildApp();
  await app.ready();
  try {
    const root = await app.inject({
      method: "GET",
      url: "/docs/json",
    });
    assert.equal(root.statusCode, 200);
    assert.equal(root.json().servers, undefined);

    const prefixed = await app.inject({
      method: "GET",
      url: "/docs/json",
      headers: {
        "x-forwarded-prefix": "/triptap",
      },
    });
    assert.deepEqual(prefixed.json().servers, [
      {
        url: "/triptap",
      },
    ]);
    // The transform must not leak into later root requests.
    const again = await app.inject({
      method: "GET",
      url: "/docs/json",
    });
    assert.equal(again.json().servers, undefined);
  } finally {
    await app.close();
  }
});

test("the Swagger UI page uses relative asset URLs when requested with a trailing slash", async () => {
  const app = await buildApp();
  await app.ready();
  try {
    const page = await app.inject({
      method: "GET",
      url: "/docs/",
    });
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /href="\.\/static\/swagger-ui\.css"/);
    assert.doesNotMatch(page.body, /(?:href|src)="\//);
  } finally {
    await app.close();
  }
});
