import type { FastifyInstance, FastifyReply } from "fastify";
import type {
  SetBookmarkChoicesInput,
  SetBookmarkProgressInput,
  UpdateBookmarkSectionInput,
  UpdateBookmarkSectionsInput,
} from "@sentence-bank/types";

import { handleUpstreamError } from "@/routes/upstream-errors";
import { requireWriteToken } from "@/routes/write-token";
import {
  BookmarksRejectedError,
  getBookmarkReadingState,
  setBookmarkChoices,
  setBookmarkProgress,
  updateBookmarkSection,
  updateBookmarkSections,
} from "@/services/bookmarks/reading";

/**
 * Reading-state proxy routes: the LLM (and later the UI) marks bookmark sections done, sets progress
 * and Content Status through these. Each answers with the refreshed reading state. A rejection from
 * the bookmarks app keeps its status and message (e.g. the list of valid Content Status options).
 *
 * The writes go to the bookmarks app's focused endpoints (eeSimple Bookmarks #1489), never its
 * whole-bookmark PATCH, so nothing is read-modified-written here: the upstream cascades a chapter's
 * completion to its parts and refuses (400) a progress write on a sections-derived property, each in
 * one transaction. When `TRIPTAP_API_TOKEN` is set, every write needs it as a Bearer token (401
 * otherwise); reads stay open.
 */

const idParams = {
  type: "object",
  required: ["id"],
  properties: {
    id: {
      type: "string",
      minLength: 1,
    },
  },
} as const;

const sectionParams = {
  type: "object",
  required: ["id", "sectionId"],
  properties: {
    id: {
      type: "string",
      minLength: 1,
    },
    sectionId: {
      type: "string",
      minLength: 1,
    },
  },
} as const;

const propertyParams = {
  type: "object",
  required: ["id", "property"],
  properties: {
    id: {
      type: "string",
      minLength: 1,
    },
    property: {
      type: "string",
      minLength: 1,
      description: "Custom property id or slug, e.g. content-status",
    },
  },
} as const;

const sectionQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    propertyId: {
      type: "string",
      minLength: 1,
    },
  },
} as const;

export const updateSectionBody = {
  type: "object",
  additionalProperties: false,
  minProperties: 1,
  properties: {
    completed: {
      type: "boolean",
    },
    isFavorite: {
      type: "boolean",
    },
  },
} as const;

export const updateSectionsBody = {
  type: "object",
  additionalProperties: false,
  minProperties: 1,
  properties: {
    ids: {
      type: "array",
      minItems: 1,
      items: {
        type: "string",
        minLength: 1,
      },
    },
    upTo: {
      type: "string",
      minLength: 1,
    },
    completed: {
      type: "boolean",
    },
  },
} as const;

export const setProgressBody = {
  type: "object",
  required: ["current"],
  additionalProperties: false,
  properties: {
    current: {
      type: "number",
      minimum: 0,
    },
    total: {
      type: "number",
      minimum: 0,
    },
  },
} as const;

export const setChoicesBody = {
  type: "object",
  required: ["values"],
  additionalProperties: false,
  properties: {
    values: {
      type: "array",
      items: {
        type: "string",
        minLength: 1,
      },
    },
  },
} as const;

/** Run a proxy call, mapping a bookmarks-app rejection to its own status and other failures to 502/503. */
async function proxied<T>(reply: FastifyReply, run: () => Promise<T>): Promise<T | FastifyReply> {
  try {
    return await run();
  }
  catch (err) {
    if (err instanceof BookmarksRejectedError) {
      return reply.code(err.statusCode).send({
        message: err.message,
      });
    }
    return handleUpstreamError(err, reply);
  }
}

export async function bookmarkReadingRoutes(app: FastifyInstance): Promise<void> {
  // Encapsulated to this plugin: only the reading-state proxy's writes are gated.
  app.addHook("onRequest", requireWriteToken);

  app.get("/api/bookmarks/:id/reading", {
    schema: {
      tags: ["bookmarks"],
      summary: "A bookmark's sections, next unread section, progress and Content Status",
      params: idParams,
    },
  }, async (req, reply) => {
    const {
      id,
    } = req.params as { id: string };
    return proxied(reply, () => getBookmarkReadingState(id));
  });

  app.patch("/api/bookmarks/:id/sections/:sectionId", {
    schema: {
      tags: ["bookmarks"],
      summary: "Mark one section done/undone (a chapter cascades to its parts)",
      params: sectionParams,
      querystring: sectionQuery,
      body: updateSectionBody,
    },
  }, async (req, reply) => {
    const {
      id, sectionId,
    } = req.params as { id: string;
      sectionId: string; };
    const {
      propertyId,
    } = req.query as { propertyId?: string };
    return proxied(reply, () => updateBookmarkSection(id, sectionId, req.body as UpdateBookmarkSectionInput, propertyId));
  });

  app.patch("/api/bookmarks/:id/sections", {
    schema: {
      tags: ["bookmarks"],
      summary: "Mark several sections done: { ids } or { upTo }",
      params: idParams,
      querystring: sectionQuery,
      body: updateSectionsBody,
    },
  }, async (req, reply) => {
    const {
      id,
    } = req.params as { id: string };
    const {
      propertyId,
    } = req.query as { propertyId?: string };
    return proxied(reply, () => updateBookmarkSections(id, req.body as UpdateBookmarkSectionsInput, propertyId));
  });

  app.put("/api/bookmarks/:id/progress/:property", {
    schema: {
      tags: ["bookmarks"],
      summary: "Set one progress value",
      params: propertyParams,
      body: setProgressBody,
    },
  }, async (req, reply) => {
    const {
      id, property,
    } = req.params as { id: string;
      property: string; };
    return proxied(reply, () => setBookmarkProgress(id, property, req.body as SetBookmarkProgressInput));
  });

  app.put("/api/bookmarks/:id/choices/:property", {
    schema: {
      tags: ["bookmarks"],
      summary: "Set one choices value (e.g. content-status), by option label or slug",
      params: propertyParams,
      body: setChoicesBody,
    },
  }, async (req, reply) => {
    const {
      id, property,
    } = req.params as { id: string;
      property: string; };
    return proxied(reply, () => setBookmarkChoices(id, property, req.body as SetBookmarkChoicesInput));
  });
}
