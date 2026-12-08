import type { SentenceTermCategory } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createBookmarksTermJsonSchema } from "@sentence-bank/types";

import { idOf, notFound, rawQuery, sendMedia } from "@/routes/handlers";
import { describeProps } from "@/routes/schemas/docs";
import { bookmarksDocs as docs } from "@/routes/schemas/settings-docs";
import { handleUpstreamError } from "@/routes/upstream-errors";
import {
  createVocabularyTerm,
  fetchTags,
  fetchTaxonomies,
  fetchTerms,
  fetchVocabulary,
  getBookmark,
  getBookmarkImage,
  getBookmarkScreenshot,
  listAllSections,
  listBookmarkResources,
  listBookmarksByTag,
  listBookmarksForCategory,
  listSectionsByTag,
} from "@/services/bookmarks";

const taxonomyParams = {
  type: "object",
  required: ["id"],
  properties: {
    id: {
      type: "string",
      description: "The taxonomy id (GET /api/bookmarks/taxonomies).",
    },
  },
} as const;

const CATEGORY_ENUM = ["vocabulary", "grammar", "general", "resource"] as const;

const vocabularyQuery = {
  type: "object",
  properties: {
    category: {
      type: "string",
      enum: CATEGORY_ENUM,
      description: "Tag channel: `vocabulary` (default), `grammar`, `general` or `resource`.",
    },
  },
} as const;

const createTermBody = describeProps(createBookmarksTermJsonSchema, {
  name: "The new term's name. Required.",
  category:
    "Which channel's source to create it under: `vocabulary` (default), `grammar`, `general` or `resource`.",
});

const recordsQuery = {
  type: "object",
  required: ["category"],
  properties: {
    category: {
      type: "string",
      enum: CATEGORY_ENUM,
      description: "Tag channel: `vocabulary` (default), `grammar`, `general` or `resource`.",
    },
  },
} as const;

const recordParams = {
  type: "object",
  required: ["id"],
  properties: {
    id: {
      type: "string",
      description: "The bookmark id.",
    },
  },
} as const;

const byTagParams = {
  type: "object",
  required: ["tagId"],
  properties: {
    tagId: {
      type: "string",
      description: "A bookmarks-app tag id.",
    },
  },
} as const;

const imageParams = {
  type: "object",
  required: ["bookmarkId", "imageId"],
  properties: {
    bookmarkId: {
      type: "string",
      description: "The bookmark id.",
    },
    imageId: {
      type: "string",
      description: "The image id.",
    },
  },
} as const;

const screenshotParams = {
  type: "object",
  required: ["bookmarkId"],
  properties: {
    bookmarkId: {
      type: "string",
      description: "The bookmark id.",
    },
  },
} as const;

/**
 * Bookmarks proxy routes, mounted under `/api/bookmarks`. They forward read-only calls to the
 * external bookmarks host (Tailnet-only, no auth) so the browser never has to reach it directly.
 * A missing endpoint returns 503; an unreachable host returns 502.
 */
export async function bookmarksRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/bookmarks/tags",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "List bookmarks-app tags",
        description: "Read-only proxy.",
      },
      config: docs.tags,
    },
    async (_req, reply) => {
      try {
        return await fetchTags();
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/taxonomies",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "List bookmarks-app taxonomies",
        description: "Read-only proxy.",
      },
      config: docs.taxonomies,
    },
    async (_req, reply) => {
      try {
        return await fetchTaxonomies();
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/taxonomies/:id/terms",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "List a taxonomy's terms",
        description: "Read-only proxy.",
        params: taxonomyParams,
      },
      config: docs.terms,
    },
    async (req, reply) => {
      try {
        return await fetchTerms(idOf(req));
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/vocabulary",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "A tag channel's choices",
        description:
          "The terms a picker offers for one channel, from its configured source (Settings → bookmarks).",
        querystring: vocabularyQuery,
      },
      config: docs.vocabulary,
    },
    async (req, reply) => {
      const { category } = req.query as { category?: SentenceTermCategory };
      try {
        return await fetchVocabulary(category);
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/records",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "Bookmarks in a channel's source",
        description:
          "Deduped and sorted by title; `sections` are empty here (fetch one record for them).",
        querystring: recordsQuery,
      },
      config: docs.records,
    },
    async (req, reply) => {
      const { category } = req.query as { category: SentenceTermCategory };
      try {
        return await listBookmarksForCategory(category);
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/resources",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "The Library",
        description:
          "Every bookmark in the resource channel's source, with website, runtime, complexity and progress.",
      },
      config: docs.resources,
    },
    async (_req, reply) => {
      try {
        return await listBookmarkResources();
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/by-tag/:tagId",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "Bookmarks with a tag",
        description: "E.g. the bookmarks under a grammar note's tag.",
        params: byTagParams,
      },
      config: docs.byTag,
    },
    async (req, reply) => {
      const { tagId } = req.params as { tagId: string };
      try {
        return await listBookmarksByTag(tagId);
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/sections",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "Every bookmark section",
        description: "Fetches the whole collection; slow on a large library.",
      },
      config: docs.sections,
    },
    async (_req, reply) => {
      try {
        return await listAllSections();
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/sections-by-tag/:tagId",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "Bookmark sections with a tag",
        description:
          "Sections whose own tags include the tag (bookmark-level tags don't count). Fetches the whole collection.",
        params: byTagParams,
      },
      config: docs.sectionsByTag,
    },
    async (req, reply) => {
      const { tagId } = req.params as { tagId: string };
      try {
        return await listSectionsByTag(tagId);
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/:bookmarkId/images/:imageId",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "A bookmark image (binary)",
        description:
          "The query string is forwarded to the bookmarks app (sizing/format). `imageUrl` fields already point here.",
        params: imageParams,
      },
      config: docs.image,
    },
    async (req, reply) => {
      const { bookmarkId, imageId } = req.params as { bookmarkId: string; imageId: string };
      try {
        // The caller's query carries the host's own sizing/format parameters — forward it verbatim.
        const image = await getBookmarkImage(bookmarkId, imageId, rawQuery(req));
        return sendMedia(reply, image, "No image");
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/:bookmarkId/screenshot",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "A bookmark's screenshot (binary)",
        description: "The query string is forwarded to the bookmarks app.",
        params: screenshotParams,
      },
      config: docs.screenshot,
    },
    async (req, reply) => {
      const { bookmarkId } = req.params as { bookmarkId: string };
      try {
        const image = await getBookmarkScreenshot(bookmarkId, rawQuery(req));
        return sendMedia(reply, image, "No screenshot");
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.get(
    "/api/bookmarks/records/:id",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "One bookmark with its sections",
        params: recordParams,
      },
      config: docs.record,
    },
    async (req, reply) => {
      try {
        const record = await getBookmark(idOf(req));
        if (!record) return notFound(reply, "Bookmark");
        return record;
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.post(
    "/api/bookmarks/terms",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "Create a term in the bookmarks app",
        description:
          "**Writes to the bookmarks app:** creates a child tag (tag source) or a taxonomy term (taxonomy source, nested under the drill-down term when set) in the channel's source. 503 when that channel has no source.",
        body: createTermBody,
      },
      config: docs.createTerm,
    },
    async (req, reply) => {
      const { name, category } = req.body as { name: string; category?: SentenceTermCategory };
      try {
        return await createVocabularyTerm(name, category);
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );
}
