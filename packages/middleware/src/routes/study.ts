import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AnswerStudyQuestionInput, UpdateStudySettingsInput } from "@sentence-bank/types";

import { calendarDateAt } from "@sentence-bank/types";

import { getStudySettings, updateStudySettings } from "@/services/settings";
import { getDailyStudyOptions } from "@/services/study-plan";
import { StudyAnswerError, answerStudyQuestion } from "@/services/study-plan/answer";
import { isLoggedStudyPath, listStudyCalls, parsePayload, recordStudyCall } from "@/services/study-plan/log";

/**
 * The LLM-facing study API: the day's options, answering the Question of the Day, the study settings
 * (public base URL), and the call log the LLM log page reads. See `types/src/study-options.ts`.
 */

const tzOffsetMinutes = {
  type: "integer",
  minimum: -840,
  maximum: 840,
  default: 0,
  description: "The caller's Date#getTimezoneOffset() (New York in winter = 300)",
} as const;

const dailyOptionsQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    tzOffsetMinutes,
    date: {
      type: "string",
      pattern: "^\\d{4}-\\d{2}-\\d{2}$",
    },
    limit: {
      type: "integer",
      minimum: 1,
      maximum: 100,
      default: 20,
    },
  },
} as const;

export const answerBody = {
  type: "object",
  required: ["questionSheetId", "slotId", "value"],
  additionalProperties: false,
  properties: {
    questionSheetId: {
      type: "string",
      format: "uuid",
    },
    slotId: {
      type: "string",
      minLength: 1,
    },
    value: {
      type: "string",
      minLength: 1,
    },
    feedback: {
      type: "object",
      required: ["correct"],
      additionalProperties: false,
      properties: {
        correct: {
          type: "boolean",
        },
        correction: {
          type: ["string", "null"],
        },
        reasoning: {
          type: ["string", "null"],
        },
        intendedMeaning: {
          type: ["string", "null"],
        },
        actualMeaning: {
          type: ["string", "null"],
        },
      },
    },
  },
} as const;

const answerQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    tzOffsetMinutes,
  },
} as const;

const logQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    path: {
      type: "string",
    },
    since: {
      type: "string",
      format: "date-time",
    },
    limit: {
      type: "integer",
      minimum: 1,
      maximum: 500,
      default: 100,
    },
  },
} as const;

const updateStudySettingsBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    publicBaseUrl: {
      type: ["string", "null"],
    },
  },
} as const;

/**
 * The origin the caller reached TripTap at, from a reverse proxy's `X-Forwarded-Host` — a link
 * fallback when no public base URL is configured. The plain `Host` is not used: behind the gateway it
 * is the internal middleware address. Empty (relative links) when no proxy reported one.
 */
function requestOrigin(req: FastifyRequest): string {
  const host = String(req.headers["x-forwarded-host"] ?? "").split(",")[0].trim();
  if (!host) return "";
  const proto = String(req.headers["x-forwarded-proto"] ?? "https").split(",")[0].trim();
  return `${proto}://${host}`;
}

/**
 * Log every LLM-facing call (see `isLoggedStudyPath`) with its request and response bodies. Registered
 * on the root instance so it also sees the bookmark reading-state proxy routes.
 */
export function registerStudyCallLog(app: FastifyInstance): void {
  const responses = new WeakMap<FastifyRequest, unknown>();
  app.addHook("onSend", async (req, _reply, payload) => {
    if (isLoggedStudyPath(req.url.split("?")[0])) responses.set(req, payload);
    return payload;
  });
  app.addHook("onResponse", async (req, reply) => {
    const [path, query] = req.url.split("?");
    if (!isLoggedStudyPath(path)) return;
    await recordStudyCall({
      method: req.method,
      path,
      query: query ?? null,
      requestBody: req.body ?? null,
      responseBody: parsePayload(responses.get(req)),
      statusCode: reply.statusCode,
      durationMs: reply.elapsedTime,
    });
  });
}

export async function studyRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/study/daily-options", {
    schema: {
      tags: ["study"],
      summary: "Everything an LLM needs to propose today's study: status, goals, fixed items, ranked options, paths",
      querystring: dailyOptionsQuery,
    },
  }, async (req) => {
    const query = req.query as { tzOffsetMinutes: number;
      date?: string;
      limit: number; };
    return getDailyStudyOptions({
      ...query,
      fallbackBaseUrl: requestOrigin(req),
    });
  });

  app.post("/api/study/daily-question/answer", {
    schema: {
      tags: ["study"],
      summary: "Save an answer (and optional feedback as its correction) into the sheet's working attempt",
      querystring: answerQuery,
      body: answerBody,
    },
  }, async (req, reply) => {
    const {
      tzOffsetMinutes: offset,
    } = req.query as { tzOffsetMinutes: number };
    try {
      return await answerStudyQuestion(req.body as AnswerStudyQuestionInput, calendarDateAt(new Date(), offset));
    }
    catch (err) {
      if (err instanceof StudyAnswerError) {
        return reply.code(err.statusCode).send({
          message: err.message,
        });
      }
      throw err;
    }
  });

  app.get("/api/study/log", {
    schema: {
      tags: ["study"],
      summary: "The LLM call log, newest first",
      querystring: logQuery,
    },
  }, async (req) => {
    const {
      path, since, limit,
    } = req.query as { path?: string;
      since?: string;
      limit: number; };
    return listStudyCalls({
      pathPrefix: path || undefined,
      since: since ? new Date(since) : undefined,
      limit,
    });
  });

  app.get("/api/settings/study", {
    schema: {
      tags: ["settings"],
    },
  }, async () => getStudySettings());

  app.patch("/api/settings/study", {
    schema: {
      tags: ["settings"],
      body: updateStudySettingsBody,
    },
  }, async req => updateStudySettings(req.body as UpdateStudySettingsInput));
}
