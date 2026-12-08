import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import Fastify from "fastify";

import { buildGateway } from "../app.js";
import { normalizeBasePath, stripBasePath } from "../base-path.js";

const INDEX_HTML =
  '<!doctype html><script type="module" src="/triptap/assets/index-abc.js"></script>';

describe("normalizeBasePath", () => {
  it("treats unset, empty and slash-only values as the root", () => {
    for (const raw of [undefined, null, "", "/", "//", "  "]) {
      assert.equal(normalizeBasePath(raw), "");
    }
  });

  it("adds a leading slash and drops trailing ones", () => {
    for (const raw of ["triptap", "/triptap", "/triptap/", "triptap//", " /triptap/ "]) {
      assert.equal(normalizeBasePath(raw), "/triptap");
    }
    assert.equal(normalizeBasePath("/apps/triptap/"), "/apps/triptap");
  });
});

describe("stripBasePath", () => {
  it("strips a whole leading segment only", () => {
    assert.equal(stripBasePath("/triptap/", "/triptap"), "/");
    assert.equal(stripBasePath("/triptap/api/x?y=1", "/triptap"), "/api/x?y=1");
    assert.equal(stripBasePath("/triptapfoo", "/triptap"), null);
    assert.equal(stripBasePath("/triptapfoo/api/x", "/triptap"), null);
    assert.equal(stripBasePath("/triptap", "/triptap"), null);
    assert.equal(stripBasePath("/api/x", "/triptap"), null);
  });

  it("never strips at the root", () => {
    assert.equal(stripBasePath("/api/x", ""), null);
  });
});

/** A stand-in middleware that echoes what it received, plus Swagger-like redirect/404 behaviour. */
async function startUpstream() {
  const upstream = Fastify();
  upstream.get("/api/echo", async req => ({
    url: req.url,
    prefix: req.headers["x-forwarded-prefix"] ?? null,
  }));
  upstream.get("/docs", async () => "docs-page");
  upstream.get("/docs/", async () => "docs-page");
  upstream.get("/docs/json", async req => ({
    openapi: "3.0.3",
    prefix: req.headers["x-forwarded-prefix"] ?? null,
  }));
  upstream.get("/docs/static/index.html", async (_req, reply) => reply.redirect("/docs/"));
  upstream.setNotFoundHandler((_req, reply) =>
    reply.code(404).send({
      message: "Route not found",
    }),
  );
  await upstream.listen({
    port: 0,
    host: "127.0.0.1",
  });
  return upstream;
}

function makeClientDist() {
  const dir = mkdtempSync(join(tmpdir(), "gateway-dist-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), INDEX_HTML);
  writeFileSync(join(dir, "assets", "index-abc.js"), "console.log(1)");
  writeFileSync(join(dir, "favicon.ico"), "ico");
  return dir;
}

for (const baseUrl of [undefined, "/", "/triptap", "triptap/"]) {
  const prefixed = normalizeBasePath(baseUrl) === "/triptap";

  describe(`gateway with BASE_URL=${JSON.stringify(baseUrl)}`, () => {
    let upstream;
    let gateway;
    let dist;

    before(async () => {
      upstream = await startUpstream();
      dist = makeClientDist();
      gateway = await buildGateway({
        middlewareUrl: `http://127.0.0.1:${upstream.server.address().port}`,
        clientDist: dist,
        baseUrl,
      });
    });

    after(async () => {
      await gateway.close();
      await upstream.close();
      rmSync(dist, {
        recursive: true,
        force: true,
      });
    });

    const get = url =>
      gateway.inject({
        method: "GET",
        url,
      });

    // Root behaviour is unchanged whatever BASE_URL is.
    it("serves the SPA, assets, health and API at the root", async () => {
      assert.equal((await get("/")).body, INDEX_HTML);
      assert.equal((await get("/assets/index-abc.js")).statusCode, 200);
      assert.equal((await get("/some/client/route")).body, INDEX_HTML);
      assert.deepEqual((await get("/healthz")).json(), {
        status: "ok",
      });
      const api = (await get("/api/echo?x=1")).json();
      assert.deepEqual(api, {
        url: "/api/echo?x=1",
        prefix: null,
      });
      const missing = await get("/api/does-not-exist");
      assert.equal(missing.statusCode, 404);
      assert.match(missing.headers["content-type"], /json/);
      assert.equal((await get("/docs/json")).json().prefix, null);
    });

    it("ignores a client-supplied x-forwarded-prefix", async () => {
      const res = await gateway.inject({
        method: "GET",
        url: "/api/echo",
        headers: {
          "x-forwarded-prefix": "/evil",
        },
      });
      assert.equal(res.json().prefix, null);
    });

    if (!prefixed) return;

    it("redirects the bare prefix to the trailing-slash form, keeping the query", async () => {
      const res = await get("/triptap");
      assert.equal(res.statusCode, 301);
      assert.equal(res.headers.location, "/triptap/");
      assert.equal((await get("/triptap?a=1")).headers.location, "/triptap/?a=1");
    });

    it("serves the SPA shell, assets and deep links under the prefix", async () => {
      assert.equal((await get("/triptap/")).body, INDEX_HTML);
      assert.equal((await get("/triptap/assets/index-abc.js")).statusCode, 200);
      assert.equal((await get("/triptap/favicon.ico")).statusCode, 200);
      assert.equal((await get("/triptap/some/client/route")).body, INDEX_HTML);
    });

    it("serves health under the prefix", async () => {
      assert.deepEqual((await get("/triptap/healthz")).json(), {
        status: "ok",
      });
    });

    it("proxies the API under the prefix with the prefix stripped and announced", async () => {
      assert.deepEqual((await get("/triptap/api/echo?x=1")).json(), {
        url: "/api/echo?x=1",
        prefix: "/triptap",
      });
    });

    it("never answers an unknown API or docs path with the SPA shell", async () => {
      for (const url of ["/triptap/api/does-not-exist", "/triptap/docs/nope"]) {
        const res = await get(url);
        assert.equal(res.statusCode, 404, url);
        assert.match(res.headers["content-type"], /json/, url);
        assert.notEqual(res.body, INDEX_HTML, url);
      }
    });

    it("serves Swagger under the prefix", async () => {
      const bare = await get("/triptap/docs");
      assert.equal(bare.statusCode, 302);
      assert.equal(bare.headers.location, "/triptap/docs/");
      assert.equal((await get("/triptap/docs/")).body, "docs-page");
      assert.equal((await get("/triptap/docs/json")).json().prefix, "/triptap");
      // A root-relative redirect from the middleware keeps the prefix.
      const redirect = await get("/triptap/docs/static/index.html");
      assert.equal(redirect.headers.location, "/triptap/docs/");
      // Unprefixed docs are untouched.
      assert.equal((await get("/docs")).body, "docs-page");
      assert.equal((await get("/docs/static/index.html")).headers.location, "/docs/");
    });

    it("does not treat a look-alike path as the prefix", async () => {
      // Falls through to the root SPA fallback exactly as any unknown root path would, never to the
      // API proxy as if `/triptapapi/...` were `/api/...`.
      const res = await get("/triptapfoo");
      assert.equal(res.body, INDEX_HTML);
      const lookalikeApi = await get("/triptapapi/echo");
      assert.equal(lookalikeApi.body, INDEX_HTML);
      assert.notEqual(lookalikeApi.headers["content-type"], "application/json; charset=utf-8");
    });
  });
}
