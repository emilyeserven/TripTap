// The gateway's HTTP surface, separate from `server.js` (which applies migrations and supervises the
// middleware process) so it can be built and exercised in tests against a stand-in upstream.
import { existsSync } from "node:fs";

import fastifyHttpProxy from "@fastify/http-proxy";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";

import { normalizeBasePath, stripBasePath } from "./base-path.js";

/** The header telling the middleware which prefix the gateway stripped (empty/absent at the root). */
const PREFIX_HEADER = "x-forwarded-prefix";

/** `/api` and `/docs` (and anything under them) belong to the middleware, never the SPA shell. */
function isMiddlewarePath(url) {
  return url.startsWith("/api") || url.startsWith("/docs");
}

/**
 * Build the gateway Fastify instance.
 *
 * @param {object} options
 * @param {string} options.middlewareUrl  Upstream for `/api/*` and `/docs/*`, e.g. `http://127.0.0.1:3001`.
 * @param {string} options.clientDist     Directory of the client's static build (may not exist).
 * @param {string} [options.baseUrl]      The `BASE_URL` sub-path (e.g. `/triptap`); unset or `/` = root.
 * @param {boolean} [options.logger]
 */
export async function buildGateway({ middlewareUrl, clientDist, baseUrl, logger = false }) {
  const basePath = normalizeBasePath(baseUrl);

  const app = Fastify({
    logger,
    // Strip the base path before routing, so `/triptap/api/x` routes exactly like `/api/x`. Requests
    // without the prefix are left alone, keeping direct access (`http://host:3002/api/...`) working.
    rewriteUrl: req => stripBasePath(req.url, basePath) ?? req.url,
  });

  /** Whether this request arrived under the base path (and had it stripped). */
  const underBase = req => Boolean(basePath) && req.originalUrl !== req.url;

  if (basePath) {
    // `/triptap` → `/triptap/`: the client's relative URLs and the router need the trailing slash.
    app.get(basePath, (req, reply) => {
      const query = req.url.slice(basePath.length);
      return reply.redirect(`${basePath}/${query}`, 301);
    });

    // Swagger UI's page builds absolute `/docs/static/...` asset URLs when requested without a
    // trailing slash, and relative ones with it — so send the prefixed bare `/docs` to `/docs/`.
    app.addHook("onRequest", async (req, reply) => {
      if (!underBase(req)) return;
      const [path, query] = req.url.split(/\?(.*)/s);
      if (path === "/docs") {
        return reply.redirect(`${basePath}/docs/${query ? `?${query}` : ""}`, 302);
      }
    });
  }

  const replyOptions = {
    // Tell the middleware the public prefix (Swagger `servers`, absolute links for LLM clients). Any
    // client-supplied value is dropped so only the gateway can set it.
    rewriteRequestHeaders: (req, headers) => {
      const next = {
        ...headers,
      };
      delete next[PREFIX_HEADER];
      if (underBase(req)) next[PREFIX_HEADER] = basePath;
      return next;
    },
    // A root-relative redirect from the middleware (e.g. Swagger's `/docs/`) must keep the prefix.
    rewriteHeaders: (headers, req) => {
      const location = headers.location;
      if (
        underBase(req) &&
        typeof location === "string" &&
        location.startsWith("/") &&
        !location.startsWith("//")
      ) {
        return {
          ...headers,
          location: `${basePath}${location}`,
        };
      }
      return headers;
    },
  };

  await app.register(fastifyHttpProxy, {
    upstream: middlewareUrl,
    prefix: "/api",
    rewritePrefix: "/api",
    replyOptions,
  });

  // Expose the middleware's Swagger UI + OpenAPI spec (served at /docs, /docs/json) in production so
  // other apps can discover and call this API. Registered as a separate prefix since it isn't /api.
  await app.register(fastifyHttpProxy, {
    upstream: middlewareUrl,
    prefix: "/docs",
    rewritePrefix: "/docs",
    replyOptions,
  });

  app.get("/healthz", async () => ({
    status: "ok",
  }));

  if (existsSync(clientDist)) {
    await app.register(fastifyStatic, {
      root: clientDist,
      wildcard: false,
    });
    // SPA fallback: serve index.html for client-side routes. `/api` and `/docs` are proxied above and
    // must never fall through to the SPA shell — with or without the base path, since `req.url` has
    // already had the prefix stripped.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && !isMiddlewarePath(req.url)) {
        return reply.sendFile("index.html");
      }
      return reply.code(404).send({
        message: "Not found",
      });
    });
  } else {
    console.warn(`[gateway] client build not found at ${clientDist} — serving API only.`);
  }

  return app;
}
