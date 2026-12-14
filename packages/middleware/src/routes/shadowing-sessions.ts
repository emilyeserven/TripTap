import type {
  CreateShadowingSessionInput,
  UpdateShadowingSessionInput,
} from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createShadowingSessionJsonSchema } from "@sentence-bank/types";

import { idOf, notFound, sendMedia } from "@/routes/handlers";
import {
  bool,
  crudDocs,
  describeProps,
  entitySchema,
  errorResponse,
  rowFields,
  str,
  arr,
  obj,
  int,
  validationError,
} from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import { handleUpstreamError } from "@/routes/upstream-errors";
import {
  createShadowingSession,
  deleteShadowingSession,
  getShadowingSession,
  getShadowingSessionMedia,
  listShadowingSessions,
  setShadowingSessionAudio,
  updateShadowingSession,
} from "@/services/shadowing-sessions";
import {
  CaptionsNotFoundError,
  CaptionsUnavailableError,
  fetchCaptionSegments,
} from "@/services/youtube-captions";

/** An uploaded audio file can be large, but well under a `.apkg` — cap at 100 MiB. */
const MAX_AUDIO_BYTES = 100 * 1024 * 1024;

const createShadowingSessionBody = describeProps(createShadowingSessionJsonSchema, {
  title: "Name. Required.",
  language: "Target language, e.g. `Japanese`. Required.",
  date: "The day it happened, `YYYY-MM-DD`. Required. Lists sort by this, newest first.",
  videoUrl: "The YouTube URL practised with, or null.",
  bookmarkId: "The bookmarks-app bookmark it was based on (e.g. the video or book), or null.",
  bookmarkTitle:
    "That bookmark's title, captured when picked (so display needs no bookmarks call).",
  bookmarkUrl: "That bookmark's URL, captured when picked.",
  section:
    "The bookmark section it focused on: `{ id, label, type: name|url|page|timestamp, startValue?, endValue? }`, or null.",
  defaultMaxReplays:
    "Loops per segment when a segment doesn't set its own (at least 1). Defaults to 3.",
  completedLoops:
    "Segment loops completed across all practice runs; each earns 0.25 XP. Defaults to 0.",
  defaultGapMs:
    "Silent gap between loops, in ms, when a segment doesn't set its own. Defaults to 0.",
  segments:
    "Practice segments: `{ id, label?, startMs, endMs, maxReplays?, gapMs? }[]`. GET /api/shadowing-sessions/captions can draft these from a video's captions. Replaced whole on PATCH.",
  entries:
    "Timestamped notes: `{ id, text, context?, timestampMs, mode: typing-start|submit, source: video|stopwatch }[]`. Replaced whole on PATCH.",
  terms:
    "Bookmarks-app tags on the session: `{ id, name, kind, sourceId, sourceLabel, category }[]`.",
  learningArea:
    "Learning area its XP feeds (Speaking, Listening, Reading, Writing, Grammar, Vocabulary); null means Speaking.",
  countsTowardXp: "When false, the session earns no XP. Defaults to true.",
  sentenceListId:
    "The sentence list to practise from (UUID); null for an ad-hoc session. Members that aren't shadowable are skipped.",
});

const updateShadowingSessionBody = updateBodyOf(createShadowingSessionBody);

const captionsQuery = {
  type: "object",
  required: ["videoUrl"],
  properties: {
    videoUrl: {
      type: "string",
      minLength: 1,
      description:
        "A YouTube URL (watch, youtu.be, shorts or embed) or a bare 11-character video id.",
    },
    lang: {
      type: "string",
      description:
        "Preferred caption language: a code (`ja`) or the session's language name (`Japanese`). Human captions in it win over auto-generated ones; with no match (or no `lang`) the first human track is used.",
    },
  },
} as const;

const docs = crudDocs(
  "Shadowing session",
  entitySchema(
    "A shadowing session: a video (or uploaded audio) cut into looped practice segments, plus timestamped notes.",
    {
      ...rowFields("Shadowing session"),
      hasAudio: bool(
        "True when an audio file was uploaded (GET /api/shadowing-sessions/{id}/audio).",
      ),
    },
    createShadowingSessionBody,
  ),
);

const notFoundError = errorResponse("`Shadowing session not found`.");
const storageDown = {
  502: errorResponse("Object storage did not answer."),
  503: errorResponse("Object storage (S3) is not configured on this deployment."),
};

const captionsDocs = {
  docResponses: {
    200: obj("Draft segments.", {
      segments: arr(
        "In playback order.",
        obj("A segment drafted from merged caption cues.", {
          startMs: int("Start, in ms."),
          endMs: int("End, in ms."),
          label: str("The caption text it covers."),
        }),
      ),
    }),
    400: validationError,
    404: errorResponse("Not a recognizable YouTube URL, or the video has no usable captions."),
    502: errorResponse("YouTube could not be reached or answered with an error."),
  },
};

const audioUploadDocs = {
  docResponses: {
    200: {
      ...docs.get.docResponses[200],
      description: "Uploaded. The session, with `hasAudio: true`.",
    },
    400: errorResponse(
      "`Expected an audio file upload` (no `file` part), or the id is not a UUID.",
    ),
    404: notFoundError,
    413: errorResponse("`The audio file is too large to upload` (over 100 MiB)."),
    ...storageDown,
  },
};

const audioDocs = {
  docResponses: {
    200: {
      description: "The audio file (binary).",
    },
    404: errorResponse("`No audio for this session` (also when the session doesn't exist)."),
    ...storageDown,
  },
};

/** CRUD routes for shadowing practice sessions, mounted under `/api/shadowing-sessions`. */
export async function shadowingSessionsRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/shadowing-sessions",
    {
      schema: {
        tags: ["shadowing-sessions"],
        summary: "List shadowing sessions",
        description: "Newest first (by `date`, then creation).",
      },
      config: docs.list,
    },
    async () => listShadowingSessions(),
  );

  // Derive practice segments from a YouTube video's captions (static path — matched before `:id`).
  app.get(
    "/api/shadowing-sessions/captions",
    {
      schema: {
        tags: ["shadowing-sessions"],
        summary: "Draft segments from YouTube captions",
        description:
          "Fetches the video's caption track and merges cues into shadowing-sized segments. Nothing is saved: stamp each with an `id` and send them as `segments`. Scrapes YouTube's watch page, so it can break without notice.",
        querystring: captionsQuery,
      },
      config: captionsDocs,
    },
    async (req, reply) => {
      const { videoUrl, lang } = req.query as { videoUrl: string; lang?: string };
      try {
        const segments = await fetchCaptionSegments(videoUrl, lang ?? null);
        return {
          segments,
        };
      } catch (err) {
        if (err instanceof CaptionsNotFoundError)
          return reply.code(404).send({
            message: err.message,
          });
        if (err instanceof CaptionsUnavailableError)
          return reply.code(502).send({
            message: err.message,
          });
        throw err;
      }
    },
  );

  app.get(
    "/api/shadowing-sessions/:id",
    {
      schema: {
        tags: ["shadowing-sessions"],
        summary: "One shadowing session",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const session = await getShadowingSession(idOf(req));
      if (!session) return notFound(reply, "Shadowing session");
      return session;
    },
  );

  // Upload (or replace) the session's audio file. Multipart; the field is named `file`.
  app.post(
    "/api/shadowing-sessions/:id/audio",
    {
      schema: {
        tags: ["shadowing-sessions"],
        summary: "Upload the session's audio",
        description:
          "`multipart/form-data` with the file in a field named `file` (max 100 MiB). Replaces any earlier upload. Stored in object storage.",
        params: idParams,
        consumes: ["multipart/form-data"],
      },
      config: audioUploadDocs,
    },
    async (req, reply) => {
      const file = await req.file({
        limits: {
          fileSize: MAX_AUDIO_BYTES,
        },
      });
      if (!file)
        return reply.code(400).send({
          message: "Expected an audio file upload",
        });
      const buffer = await file.toBuffer();
      if (file.file.truncated) {
        return reply.code(413).send({
          message: "The audio file is too large to upload",
        });
      }
      try {
        const updated = await setShadowingSessionAudio(
          idOf(req),
          buffer,
          file.filename,
          file.mimetype || "application/octet-stream",
        );
        if (!updated) return notFound(reply, "Shadowing session");
        return updated;
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  // Stream the session's stored audio for the `<audio>` player.
  app.get(
    "/api/shadowing-sessions/:id/audio",
    {
      schema: {
        tags: ["shadowing-sessions"],
        summary: "The session's audio (binary)",
        description:
          "Streams the uploaded audio with its own Content-Type. Check `hasAudio` first.",
        params: idParams,
      },
      config: audioDocs,
    },
    async (req, reply) => {
      try {
        const media = await getShadowingSessionMedia(idOf(req));
        return sendMedia(reply, media, "No audio for this session");
      } catch (err) {
        return handleUpstreamError(err, reply);
      }
    },
  );

  app.post(
    "/api/shadowing-sessions",
    {
      schema: {
        tags: ["shadowing-sessions"],
        summary: "Create a shadowing session",
        body: createShadowingSessionBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateShadowingSessionInput;
      const created = await createShadowingSession(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/shadowing-sessions/:id",
    {
      schema: {
        tags: ["shadowing-sessions"],
        summary: "Update a shadowing session (partial)",
        description:
          "Send only the fields to change. `segments`, `entries` and `terms` are replaced whole.",
        params: idParams,
        body: updateShadowingSessionBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateShadowingSession(
        idOf(req),
        req.body as UpdateShadowingSessionInput,
      );
      if (!updated) return notFound(reply, "Shadowing session");
      return updated;
    },
  );

  app.delete(
    "/api/shadowing-sessions/:id",
    {
      schema: {
        tags: ["shadowing-sessions"],
        summary: "Delete a shadowing session",
        description: "Also deletes its uploaded audio (best effort).",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteShadowingSession(idOf(req));
      if (!deleted) return notFound(reply, "Shadowing session");
      return reply.code(204).send();
    },
  );
}
