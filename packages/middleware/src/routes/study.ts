import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AnswerStudyQuestionInput, SetStudyGoalsInput, UpdateStudySettingsInput } from "@sentence-bank/types";

import { calendarDateAt } from "@sentence-bank/types";

import { goalResourceSchema } from "@/routes/settings";
import {
  advanceGoalDocs,
  answerDocs,
  dailyOptionsDocs,
  setGoalsDocs,
  studyLogDocs,
  studySettingsDocs,
  updateStudySettingsDocs,
} from "@/routes/schemas/study-docs";
import { getStudySettings, updateStudySettings } from "@/services/settings";
import { getDailyStudyOptions } from "@/services/study-plan";
import { StudyAnswerError, answerStudyQuestion } from "@/services/study-plan/answer";
import { advanceStudyGoal, setStudyGoals, StudyGoalsError } from "@/services/study-plan/goals";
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
      description: "YYYY-MM-DD to plan for. Omit it for today in the caller's time zone (from `tzOffsetMinutes`).",
    },
    limit: {
      type: "integer",
      minimum: 1,
      maximum: 100,
      default: 20,
      description: "How many ranked `options` to return. Fixed items (due sheets, question of the day, tasks) are not counted.",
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
      description: "`fixed.questionOfTheDay.questionSheetId` from GET /api/study/daily-options.",
    },
    slotId: {
      type: "string",
      minLength: 1,
      description: "`fixed.questionOfTheDay.slotId`. Copy it; do not build one.",
    },
    value: {
      type: "string",
      minLength: 1,
      description: "The learner's own answer, verbatim. Never your answer, and never a corrected version.",
    },
    feedback: {
      type: "object",
      description: "Only when the learner asked you to check the answer. Stored as the answer's correction, which the "
        + "learner reviews in TripTap like any other correction. Omit it to save the bare answer.",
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

const goalsQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    tzOffsetMinutes,
    limit: dailyOptionsQuery.properties.limit,
  },
} as const;

const studyGoalSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title"],
  properties: {
    id: {
      type: "string",
      description: "Keep an existing goal's id (from daily-options `goals`); omit it for a new goal.",
    },
    title: {
      type: "string",
      minLength: 1,
      description: "Long-term and concrete, e.g. `Finish Genki II chapter 15`.",
    },
    notes: {
      type: ["string", "null"],
    },
    learningAreas: {
      type: "array",
      items: {
        type: "string",
        enum: ["Speaking", "Listening", "Reading", "Writing", "Grammar", "Vocabulary"],
      },
    },
    grammarPointIds: {
      type: "array",
      items: {
        type: "string",
      },
      description: "Grammar point ids from `GET /api/grammar-points?status=settled&q=`. Unknown ids are refused.",
    },
    resources: {
      type: "array",
      items: goalResourceSchema,
      description: "Bookmark resources the goal works through, optionally narrowed to sections "
        + "(ids from `GET /api/bookmarks/:id/reading`).",
    },
  },
} as const;

const setGoalsBody = {
  type: "object",
  required: ["goals"],
  additionalProperties: false,
  properties: {
    goals: {
      type: "array",
      maxItems: 3,
      items: studyGoalSchema,
      description: "The whole ordered list: the first is the main goal, the rest are sub goals. An empty list clears them.",
    },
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
      description: "TripTap's public origin, e.g. `http://host.tailnet.ts.net:3002` (no trailing slash needed). Null or \"\" clears it.",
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
      description: [
        "**The starting point for planning a study day.** Read-only; call it once per conversation (or after a write) "
        + "rather than browsing other endpoints. TripTap is the engine: it has already ranked, filtered and explained "
        + "every item. Your job is to present and narrow the choice, not to re-rank or invent items.",
        "",
        "- `status`: today's XP, the daily XP goal, streak, XP per learning area, and `lowestArea` (the most neglected one).",
        "- `goals`: the learner's main goal and sub goals, each with its grammar points and attached resources and "
        + "sections (with completion). They are deliberately **not** merged into `options`: match options to goals "
        + "yourself. `goals.actions` sets, advances and searches. `goalStatus`: if `noGoal`, suggest setting one; "
        + "`streakDays` counts days in a row with progress on the main goal, and at `streakReached` (5) ask whether it's "
        + "done and offer to advance to `next`.",
        "- `fixed`: shown regardless of what you pick. `dueSheets` are exercises with a due date within 7 days (at most 2, "
        + "soonest first) that have no attempt at all: any attempt, finished or not, dated or not, drops a sheet out; `questionOfTheDay` is the "
        + "next exercise question to ask (null when the queue is empty); `dailyTasks`, `scheduledToday` and `carriedOver` "
        + "carry a `done` flag.",
        "- `options`: the ranked pool, best first (`rank` 1 = the engine's strongest pick), excluding due sheets. Each has "
        + "structured `reasons` (`code` + `detail`; quote the detail rather than inventing a reason), an `estMinutes` "
        + "guess, an absolute `url` to do it in TripTap, and `actions`.",
        "- `paths`: pre-built bundles (`light-day`, `neglected-area`, `keep-going`, `mixed`) of option ids; offer one or mix your own.",
        "- `lineup`: what is already locked into Today's plan. Do not propose replacing it unless asked.",
        "- `signals`: machine-readable notes to mention (e.g. no goal set, a 5-day goal streak).",
        "",
        "**`actions` are ready-made calls.** Each has `method`, `path` (prefix it with `apiBaseUrl`), an example `body` and "
        + "a `note` on when to use it. Replace `<placeholders>` in the body and send it as is; do not search the API for "
        + "another way. Writes (marking a section done, setting Content Status, logging a session, answering) happen only "
        + "after the learner did the thing or asked you to.",
        "",
        "`url` and `apiBaseUrl` come from the `study.publicBaseUrl` setting; when it is unset they fall back to the "
        + "forwarded host, or are relative.",
      ].join("\n"),
      querystring: dailyOptionsQuery,
    },
    config: dailyOptionsDocs,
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
      description: [
        "Saves the learner's answer to the Question of the Day. Use the `answer` / `answerWithCorrection` actions from "
        + "`fixed.questionOfTheDay` in GET /api/study/daily-options; they are pre-filled with the ids.",
        "",
        "The answer goes into the sheet's working (incomplete) attempt, which is started on the first answer. Answering "
        + "the same slot again overwrites that slot's answer. Returns the saved attempt (answer sheet).",
        "",
        "- **404**: the question sheet does not exist, or `slotId` is not on it.",
        "- **409**: the sheet already has a complete attempt; there is nothing left to answer. Fetch daily-options again for the next question.",
        "- **400**: malformed body (e.g. missing `value`, or a `questionSheetId` that is not a UUID).",
        "",
        "Only include `feedback` when the learner asked for it. `correct` is required inside it; the other fields are optional.",
      ].join("\n"),
      querystring: answerQuery,
      body: answerBody,
    },
    config: answerDocs,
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

  /** Re-read the day after a goals write, so the caller gets the refreshed `goals` and `goalStatus`. */
  const refreshedOptions = (req: FastifyRequest) => {
    const query = req.query as { tzOffsetMinutes: number;
      limit: number; };
    return getDailyStudyOptions({
      ...query,
      fallbackBaseUrl: requestOrigin(req),
    });
  };

  app.put("/api/study/goals", {
    schema: {
      tags: ["study"],
      summary: "Set the learner's goals: the whole ordered list, first is main (at most 3)",
      description: [
        "Replaces every goal. The first goal is the **main** goal; up to two more are **sub goals** queued behind it.",
        "Interpret the learner's request, look up grammar points (`GET /api/grammar-points?status=settled&q=`) and "
        + "resources (`GET /api/bookmarks/:id/reading` for section ids), and confirm with the learner when anything is "
        + "ambiguous. Then send the whole list; to keep an existing goal, send it back with its `id`. The "
        + "`goals.actions.setGoals` action in daily-options is pre-filled with the current list.",
        "",
        "- **400**: more than 3 goals (tell the learner to drop or finish one), a missing title, or `Unknown grammar "
        + "point ids`.",
        "",
        "Returns the refreshed daily options.",
      ].join("\n"),
      querystring: goalsQuery,
      body: setGoalsBody,
    },
    config: setGoalsDocs,
  }, async (req, reply) => {
    try {
      await setStudyGoals(req.body as SetStudyGoalsInput);
    }
    catch (err) {
      if (err instanceof StudyGoalsError) {
        return reply.code(err.statusCode).send({
          message: err.message,
        });
      }
      throw err;
    }
    return refreshedOptions(req);
  });

  app.post("/api/study/goals/advance", {
    schema: {
      tags: ["study"],
      summary: "Finish the main goal: archive it and promote the first sub goal",
      description: "Only call this when the learner says the main goal is done (`goalStatus.streakReached` is a cue to "
        + "ask, never a reason to advance on your own). The finished goal moves to the profile's `completedGoals`. "
        + "**409** when there is no goal. Returns the refreshed daily options.",
      querystring: goalsQuery,
    },
    config: advanceGoalDocs,
  }, async (req, reply) => {
    try {
      await advanceStudyGoal();
    }
    catch (err) {
      if (err instanceof StudyGoalsError) {
        return reply.code(err.statusCode).send({
          message: err.message,
        });
      }
      throw err;
    }
    return refreshedOptions(req);
  });

  app.get("/api/study/log", {
    schema: {
      tags: ["study"],
      summary: "The LLM call log, newest first",
      description: "Every `/api/study/*` call and bookmark reading-state write-back, with request and response bodies, kept "
        + "30 days. For debugging what an agent did; agents do not need to read it.",
      querystring: logQuery,
    },
    config: studyLogDocs,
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
      summary: "The study API settings (public base URL)",
    },
    config: studySettingsDocs,
  }, async () => getStudySettings());

  app.patch("/api/settings/study", {
    schema: {
      tags: ["settings"],
      summary: "Update the study API settings",
      description: "Sets the public base URL that `url`s and `apiBaseUrl` in daily-options are built from. `null` or "
        + "an empty string clears it; an omitted field is left as is.",
      body: updateStudySettingsBody,
    },
    config: updateStudySettingsDocs,
  }, async req => updateStudySettings(req.body as UpdateStudySettingsInput));
}
