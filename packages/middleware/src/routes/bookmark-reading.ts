import type { DocResponsesConfig } from "@/routes/schemas/docs";
import type {
  SetBookmarkChoicesInput,
  SetBookmarkProgressInput,
  UpdateBookmarkSectionInput,
  UpdateBookmarkSectionsInput,
} from "@sentence-bank/types";
import type { FastifyInstance, FastifyReply } from "fastify";

import { arr, bool, errorResponse, nullableStr, num, obj, str } from "@/routes/schemas/docs";
import { handleUpstreamError } from "@/routes/upstream-errors";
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
 */

const idParams = {
  type: "object",
  required: ["id"],
  properties: {
    id: {
      type: "string",
      minLength: 1,
      description:
        "The bookmark id (a bookmark resource id, e.g. `resource.id` from GET /api/study/daily-options).",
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
      description:
        "A `sections[].id` from GET /api/bookmarks/{id}/reading. Never guess it from a chapter name.",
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
      description:
        "The property's `propertySlug` (preferred) or `propertyId`, copied from GET /api/bookmarks/{id}/reading. " +
        "Do not assume a slug such as `progress`: read it from the GET.",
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
      description:
        'Leave it out unless the call fails with 400 "Section id is ambiguous across sections properties; ' +
        'pass propertyId" (the same section id exists in two sections properties of the bookmark). Then retry with ' +
        "that section's `propertyId` from the GET.",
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
      description:
        "true = done, false = not done. Completing a tier-1 section (a chapter) also completes all its children.",
    },
    isFavorite: {
      type: "boolean",
      description: "Star or unstar the section. Leave it out unless the learner asked.",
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
      description: "Exactly these section ids (from the GET). Send `ids` or `upTo`, never both.",
      items: {
        type: "string",
        minLength: 1,
      },
    },
    upTo: {
      type: "string",
      minLength: 1,
      description:
        "A section id: every section from the start of the list through this one (in GET order) is updated. " +
        "Send `ids` or `upTo`, never both.",
    },
    completed: {
      type: "boolean",
      description: "Defaults to true. Send false to un-mark.",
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
      description: "The new absolute value (e.g. page 120), not an increment.",
    },
    total: {
      type: "number",
      minimum: 0,
      description:
        "Optional; defaults to the stored total. Send it only when the total is unknown or changed.",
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
      description:
        "The complete new value list (it replaces the current values of this one property). Each entry must " +
        "be a `value` or `label` from that property's `choices[].options` in the GET. `[]` clears it.",
      items: {
        type: "string",
        minLength: 1,
      },
    },
  },
} as const;

/**
 * Agent guidance shared by every write route's OpenAPI description. An external LLM reads `/docs`, so
 * the behaviour it can't infer from the schema (idempotency, pass-through errors, the destructive
 * upstream PATCH) is spelled out here once.
 */
const WRITE_NOTES = [
  "",
  "",
  "**Writes are safe to retry.** Every write sets a final value (it is not a toggle or an increment), so repeating " +
    "the same call changes nothing, and each one answers with the refreshed reading state (the GET's shape): there is " +
    "no need to GET again afterwards.",
  "",
  '**Errors** are JSON `{ "message": "…" }`. A 4xx from the Bookmarks app is passed through with its own status ' +
    "and message (e.g. 404 `Section not found: ch99`, 400 listing the valid options), so read the message and fix the " +
    "request. **502** means the Bookmarks app is unreachable or failed and **503** means it is not configured: stop " +
    "and tell the learner; do not retry in a loop or try another route.",
  "",
  "**Never call the Bookmarks app directly, and never use its whole-bookmark `PATCH /api/bookmarks/{id}`** (on the " +
    "Bookmarks host, not TripTap; TripTap has no such route). Each `sectionsValues` / `progressValues` / " +
    "`choicesValues` array sent there deletes all of the bookmark's values of that type and inserts only what was " +
    "sent, so a one-section update wipes the rest, and a duplicated entry fails as a 500. These TripTap routes " +
    "touch only what they name.",
].join("\n");

const readingSection = obj("One section entry, flattened in reading order.", {
  id: str("Section id: pass it as `{sectionId}`, in `ids`, or as `upTo`."),
  name: str("Display name, e.g. `Chapter 15` or `Dialogue`."),
  propertyId: str(
    "The sections property this entry belongs to (the value for `?propertyId` when an id is ambiguous).",
  ),
  parentId: nullableStr("The tier-1 entry's id for a child; null for a tier-1 entry (a chapter)."),
  completed: bool("Whether the learner has finished it."),
  startValue: str("Where it starts, e.g. a page or timestamp."),
  endValue: str("Where it ends, when known."),
  url: str("A direct link to the section, when it has one."),
});

/** `BookmarkReadingState`, documented for `/docs` (see `types/src/bookmark-reading.ts`). */
const readingState = obj(
  "A bookmark's compact reading state. Every write answers with this, refreshed.",
  {
    id: str("The bookmark id."),
    title: str("The bookmark's title."),
    url: nullableStr("The bookmark's URL."),
    sections: arr(
      "Every section entry, flat, in reading order. Children follow their parent.",
      readingSection,
    ),
    nextUnread: {
      ...readingSection,
      nullable: true,
      description:
        "The first leaf not completed (and counted toward progress); null when everything is done.",
    },
    progress: arr(
      "Numeric progress values.",
      obj("One progress value.", {
        propertyId: str("Progress property id."),
        propertySlug: nullableStr(
          "Progress property slug; use it (or `propertyId`) as `{property}` in the PUT.",
        ),
        propertyName: str("Display name, e.g. `Progress`."),
        current: num("Current value, e.g. pages read."),
        total: num("Total, e.g. page count."),
        derived: bool(
          "True when recomputed from an exhaustive sections list: mark sections instead of PUTting it (a PUT is a 400).",
        ),
      }),
    ),
    choices: arr(
      "Every choices value on the bookmark, plus Content Status even when unset.",
      obj("One choices property.", {
        propertyId: str("Choices property id."),
        propertySlug: nullableStr(
          "Slug, e.g. `content-status`; use it (or `propertyId`) as `{property}` in the PUT.",
        ),
        propertyName: str("Display name, e.g. `Content Status`."),
        values: arr("The current values (option `value`s).", {
          type: "string",
        }),
        options: arr(
          "The only values a PUT accepts (by `value` or `label`).",
          obj("One option.", {
            value: str("Option value (slug)."),
            label: str("Option label."),
          }),
        ),
      }),
    ),
  },
);

const upstreamErrors = {
  502: errorResponse(
    "The Bookmarks app is unreachable or failed. Stop and tell the learner; don't retry in a loop.",
  ),
  503: errorResponse("The Bookmarks app is not configured on this TripTap instance."),
};

function readingResponses(ok: string, rejected: string): DocResponsesConfig {
  return {
    docResponses: {
      200: {
        ...readingState,
        description: ok,
      },
      400: errorResponse(rejected),
      404: errorResponse(
        "The bookmark, section or property does not exist (message from the Bookmarks app, e.g. `Section not found: ch99`).",
      ),
      ...upstreamErrors,
    },
  };
}

/** Run a proxy call, mapping a bookmarks-app rejection to its own status and other failures to 502/503. */
async function proxied<T>(reply: FastifyReply, run: () => Promise<T>): Promise<T | FastifyReply> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof BookmarksRejectedError) {
      return reply.code(err.statusCode).send({
        message: err.message,
      });
    }
    return handleUpstreamError(err, reply);
  }
}

export async function bookmarkReadingRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/bookmarks/:id/reading",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "A bookmark's sections, next unread section, progress and Content Status",
        description:
          "**Call this first**, before any write: it gives you the ids every write needs.\n\n" +
          "- `sections`: a flat list in reading order. A child carries its tier-1 parent's id in `parentId` (null for a tier-1 entry); " +
          "`propertyId` is the sections property it belongs to.\n" +
          "- `nextUnread`: the first leaf that is not completed (and counts toward progress), or null when everything is done. " +
          'Use it to answer "where am I?".\n' +
          "- `progress[]`: numeric progress values. If `derived: true`, the value is computed from the sections: " +
          "**do not PUT it**, mark sections instead.\n" +
          "- `choices[]`: every choices value plus Content Status (`propertySlug: content-status`) even when unset, " +
          "with its valid `options`.\n\n" +
          "Read-only and safe to call any time. 404 when the bookmark does not exist; 502/503 when the Bookmarks app is down or not configured.",
        params: idParams,
      },
      config: readingResponses(
        "The reading state.",
        "Malformed id (the Bookmarks app's message is passed through).",
      ),
    },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      return proxied(reply, () => getBookmarkReadingState(id));
    },
  );

  app.patch(
    "/api/bookmarks/:id/sections/:sectionId",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "Mark one section done/undone (a chapter cascades to its parts)",
        description:
          "Marks one section, by its id from the GET.\n\n" +
          "**Cascade:** completing a tier-1 section (a chapter) completes all of its children in the same step, so do not mark the children yourself.\n\n" +
          "**`?propertyId`:** leave it out. Only if the Bookmarks app answers 400 because the section id is ambiguous " +
          "(the bookmark has more than one sections property) retry with that section's `propertyId`.\n\n" +
          "Derived progress (a `progress[]` entry with `derived: true`) updates itself from this; no separate progress call is needed." +
          WRITE_NOTES,
        params: sectionParams,
        querystring: sectionQuery,
        body: updateSectionBody,
      },
      config: readingResponses(
        "Written. The refreshed reading state (children of a completed chapter are completed too).",
        "Invalid body, or `Section id is ambiguous across sections properties; pass propertyId`.",
      ),
    },
    async (req, reply) => {
      const { id, sectionId } = req.params as { id: string; sectionId: string };
      const { propertyId } = req.query as { propertyId?: string };
      return proxied(reply, () =>
        updateBookmarkSection(id, sectionId, req.body as UpdateBookmarkSectionInput, propertyId),
      );
    },
  );

  app.patch(
    "/api/bookmarks/:id/sections",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "Mark several sections done: { ids } or { upTo }",
        description:
          'Bulk version of the single-section PATCH, for "I read chapters 3 to 5" or "I\'m up to section X".\n\n' +
          '- `{ "upTo": "<section id>" }`: everything from the start of the list through that section.\n' +
          '- `{ "ids": ["…", "…"] }`: exactly those sections.\n\n' +
          "Send exactly one of `ids` or `upTo`. `completed` defaults to true. All-or-nothing: if any id is unknown, nothing is written. " +
          "The same cascade and `?propertyId` rules as the single-section PATCH apply." +
          WRITE_NOTES,
        params: idParams,
        querystring: sectionQuery,
        body: updateSectionsBody,
      },
      config: readingResponses(
        "Written. The refreshed reading state.",
        "Invalid body (`Give exactly one of ids or upTo`), or an ambiguous section id (pass `?propertyId`).",
      ),
    },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const { propertyId } = req.query as { propertyId?: string };
      return proxied(reply, () =>
        updateBookmarkSections(id, req.body as UpdateBookmarkSectionsInput, propertyId),
      );
    },
  );

  app.put(
    "/api/bookmarks/:id/progress/:property",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "Set one progress value",
        description:
          "Sets one numeric progress value, e.g. the page the learner reached. `{property}` is the entry's " +
          "`propertySlug` (or `propertyId`) from the GET's `progress[]`.\n\n" +
          "**Check `derived` first.** When that entry has `derived: true`, its value is computed from the sections and this call " +
          "returns **400**: mark sections with the section PATCH routes instead.\n\n" +
          "`current` is an absolute value, not an increment. `total` keeps the stored total when omitted, but the first " +
          "write for a bookmark must include it (400 otherwise). A property of the wrong type (not a progress property) is also a 400." +
          WRITE_NOTES,
        params: propertyParams,
        body: setProgressBody,
      },
      config: readingResponses(
        "Written. The refreshed reading state.",
        "Derived progress (`… is derived from this bookmark's sections; mark sections complete instead`), " +
          "a missing `total` on the first write, a property that isn't a progress property, or an invalid body.",
      ),
    },
    async (req, reply) => {
      const { id, property } = req.params as { id: string; property: string };
      return proxied(reply, () =>
        setBookmarkProgress(id, property, req.body as SetBookmarkProgressInput),
      );
    },
  );

  app.put(
    "/api/bookmarks/:id/choices/:property",
    {
      schema: {
        tags: ["bookmarks"],
        summary: "Set one choices value (e.g. content-status), by option label or slug",
        description:
          "Replaces the values of one choices property, most often Content Status: " +
          '`PUT /api/bookmarks/{id}/choices/content-status` with `{ "values": ["reading"] }`.\n\n' +
          "**Use only options the GET lists** in that property's `choices[].options` (match by `value` or `label`). " +
          "An unknown option gets a 400 whose message lists the valid ones; correct it from that list rather than guessing again. " +
          "`[]` clears the property. Only change Content Status when the learner's progress clearly calls for it (e.g. they finished the book) or they ask." +
          WRITE_NOTES,
        params: propertyParams,
        body: setChoicesBody,
      },
      config: readingResponses(
        "Written. The refreshed reading state.",
        'Unknown option (`Unknown option(s) for "Content Status": done. Valid: …`), a property that isn\'t a ' +
          "choices property, or an invalid body.",
      ),
    },
    async (req, reply) => {
      const { id, property } = req.params as { id: string; property: string };
      return proxied(reply, () =>
        setBookmarkChoices(id, property, req.body as SetBookmarkChoicesInput),
      );
    },
  );
}
