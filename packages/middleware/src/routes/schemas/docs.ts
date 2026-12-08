/**
 * Documentation-only response schemas for the OpenAPI spec served at `/docs`.
 *
 * External LLM agents read that spec, so the agent-facing routes document their success and error
 * responses field by field. Putting those schemas on a route's `schema.response` would also make
 * Fastify *serialize* with them (fast-json-stringify drops undeclared fields and coerces types), which
 * would change what the API sends. Instead a route lists them under `config.docResponses`, and
 * {@link docResponsesTransform} (the `@fastify/swagger` `transform` hook) copies them into the spec
 * only. The handlers' output is untouched. The route needs a `schema` (even just a `summary`) for
 * `@fastify/swagger` to apply the transform.
 *
 * The schemas are OpenAPI 3.0 (`nullable: true`, not type arrays) because nothing validates them.
 */

import type { SwaggerTransform } from "@fastify/swagger";
import type { FastifySchema } from "fastify";

export type Schema = Record<string, unknown>;

/** A route's documented responses, keyed by status code. */
export type DocResponses = Record<number, Schema>;

/** Route `config` carrying documentation-only responses. */
export interface DocResponsesConfig {
  docResponses: DocResponses;
}

/** `@fastify/swagger` transform: surface `config.docResponses` as the route's documented responses. */
export const docResponsesTransform: SwaggerTransform<FastifySchema> = ({ schema, url, route }) => {
  const docResponses = (route?.config as Partial<DocResponsesConfig> | undefined)?.docResponses;
  if (!docResponses || !schema || schema.response)
    return {
      schema,
      url,
    };
  return {
    schema: {
      ...schema,
      response: docResponses,
    },
    url,
  };
};

export const str = (description: string): Schema => ({
  type: "string",
  description,
});

export const nullableStr = (description: string): Schema => ({
  type: "string",
  nullable: true,
  description,
});

export const num = (description: string): Schema => ({
  type: "number",
  description,
});

export const int = (description: string): Schema => ({
  type: "integer",
  description,
});

export const bool = (description: string): Schema => ({
  type: "boolean",
  description,
});

export const arr = (description: string, items: Schema): Schema => ({
  type: "array",
  description,
  items,
});

export const obj = (
  description: string,
  properties: Record<string, Schema>,
  nullable = false,
): Schema => ({
  type: "object",
  description,
  ...(nullable
    ? {
        nullable: true,
      }
    : {}),
  properties,
});

/** TripTap's error body: `{ message }` (Fastify's own 400s also carry `statusCode`, `error`, `code`). */
export function errorResponse(description: string): Schema {
  return obj(description, {
    message: str("What went wrong, in plain English. Specific enough to fix the request from."),
    statusCode: int("The HTTP status (present on validation errors and unexpected failures)."),
    error: str("The HTTP status text, e.g. `Bad Request` (validation errors only)."),
    code: str("Fastify's error code, e.g. `FST_ERR_VALIDATION` (validation errors only)."),
  });
}

/** The 400 every route with a validated input can return. */
export const validationError = errorResponse(
  "The request failed schema validation (wrong type, missing required field, bad format). The message names the field.",
);

/* ── Entity (CRUD) documentation ──────────────────────────────────────────────────────────────── */

interface ObjectSchema {
  properties: Record<string, unknown>;
}

/**
 * A copy of a request body/query schema with a description on each named top-level property.
 * Descriptions are annotations, so validation is unchanged. Unknown keys in `descriptions` throw, so a
 * renamed field can't leave a stale description behind.
 */
export function describeProps<T extends ObjectSchema>(
  schema: T,
  descriptions: Record<string, string>,
): T {
  const properties: Record<string, unknown> = {
    ...schema.properties,
  };
  for (const [key, description] of Object.entries(descriptions)) {
    if (!(key in properties)) throw new Error(`describeProps: no property "${key}" to describe`);
    properties[key] = {
      ...(properties[key] as Schema),
      description,
    };
  }
  return {
    ...schema,
    properties,
  };
}

/**
 * The documented shape of an entity a route returns: the server-set fields (`id`, timestamps, derived
 * values) plus every property of its create body, with the body's descriptions carried over.
 */
export function entitySchema(
  description: string,
  server: Record<string, Schema>,
  body?: ObjectSchema,
): Schema {
  return obj(description, {
    ...server,
    ...(body?.properties as Record<string, Schema> | undefined),
  });
}

/** `id` / `createdAt` / `updatedAt`, as most entities carry them. */
export function rowFields(noun: string): Record<string, Schema> {
  return {
    id: str(`${noun} id (UUID).`),
    createdAt: str("Created (ISO timestamp)."),
    updatedAt: str("Last changed (ISO timestamp)."),
  };
}

const invalidId = errorResponse("The id is not a UUID.");

/** Documented responses for the five standard entity routes (list, get, create, update, delete). */
export function crudDocs(noun: string, entity: Schema) {
  const notFoundError = errorResponse(`\`${noun} not found\`.`);
  return {
    list: {
      docResponses: {
        200: arr(`Every ${noun.toLowerCase()}.`, entity),
      },
    },
    get: {
      docResponses: {
        200: entity,
        400: invalidId,
        404: notFoundError,
      },
    },
    create: {
      docResponses: {
        201: {
          ...entity,
          description: `Created. The new ${noun.toLowerCase()}.`,
        },
        400: validationError,
      },
    },
    update: {
      docResponses: {
        200: {
          ...entity,
          description: `Updated. The whole ${noun.toLowerCase()}, after the change.`,
        },
        400: validationError,
        404: notFoundError,
      },
    },
    remove: {
      docResponses: {
        204: {
          description: "Deleted. No body.",
          type: "null",
        },
        400: invalidId,
        404: notFoundError,
      },
    },
  } satisfies Record<string, DocResponsesConfig>;
}

/** Descriptions for the shared session XP fields (`SessionXpInput`). */
export const sessionXpDescriptions = {
  learningArea:
    "Learning area this session's XP feeds (Speaking, Listening, Reading, Writing, Grammar, Vocabulary); " +
    "null falls back to the feature's default.",
  countsTowardXp: "When false, the session earns no XP. Defaults to true.",
};
