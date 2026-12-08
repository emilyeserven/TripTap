import assert from "node:assert/strict";
import { test } from "node:test";

import swagger from "@fastify/swagger";
import Fastify from "fastify";

import { docResponsesTransform, obj, str } from "@/routes/schemas/docs";

/**
 * `config.docResponses` must reach the OpenAPI document without becoming a real response schema:
 * a real one would make Fastify serialize with it and drop fields it doesn't declare.
 */
test("docResponses are documented but do not change what a route sends", async () => {
  const app = Fastify();
  await app.register(swagger, {
    transform: docResponsesTransform,
    openapi: {
      info: {
        title: "t",
        version: "0",
      },
    },
  });
  app.get(
    "/thing",
    {
      schema: {
        summary: "A route with documented responses",
      },
      config: {
        docResponses: {
          200: obj("A thing.", {
            id: str("Its id."),
          }),
        },
      },
    },
    async () => ({
      id: "a",
      undeclared: 1,
    }),
  );
  await app.ready();

  const res = await app.inject({
    method: "GET",
    url: "/thing",
  });
  assert.deepEqual(res.json(), {
    id: "a",
    undeclared: 1,
  });

  const spec = app.swagger() as unknown as {
    paths: Record<string, Record<string, { responses: Record<string, { description: string }> }>>;
  };
  assert.equal(spec.paths["/thing"].get.responses["200"].description, "A thing.");
  await app.close();
});
