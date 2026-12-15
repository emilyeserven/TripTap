import type {
  AnswerStudyQuestionInput,
  CommitStudyPlanInput,
  SetStudyGoalsInput,
  UpdateStudyPlanItemInput,
  UpdateStudySettingsInput,
} from "@sentence-bank/types";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { calendarDateAt, StudyPlanError } from "@sentence-bank/types";

import { forwardedPrefix } from "@/routes/forwarded-prefix";
import {
  advanceGoalDocs,
  answerDocs,
  commitPlanDocs,
  dailyOptionsDocs,
  sheetSlotsDocs,
  studyItemDocs,
  updatePlanItemDocs,
  setGoalsDocs,
  studyLogDocs,
  studySettingsDocs,
  updateStudySettingsDocs,
} from "@/routes/schemas/study-docs";
import { goalResourceSchema, lineupExclusionsSchema } from "@/routes/settings";
import { getStudySettings, updateStudySettings } from "@/services/settings";
import { getDailyStudyOptions, getStudyItem } from "@/services/study-plan";
import {
  StudyAnswerError,
  answerStudyQuestion,
  getStudySheetSlots,
} from "@/services/study-plan/answer";
import { advanceStudyGoal, setStudyGoals, StudyGoalsError } from "@/services/study-plan/goals";
import {
  isLoggedStudyPath,
  isPreviewQuery,
  listStudyCalls,
  parsePayload,
  recordStudyCall,
} from "@/services/study-plan/log";
import { commitStudyPlan, updateStudyPlanItem } from "@/services/study-plan/plan";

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
      description:
        "YYYY-MM-DD to plan for. Omit it for today in the caller's time zone (from `tzOffsetMinutes`).",
    },
    limit: {
      type: "integer",
      minimum: 1,
      maximum: 100,
      default: 20,
      description:
        "How many ranked `options` to return. Fixed items (due sheets, question of the day, tasks) are not counted.",
    },
    verbose: {
      type: "boolean",
      default: false,
      description:
        "Return the full shape: every item with its own pre-filled `actions`, full resource and section " +
        "detail, and full links. The default compact shape lists the calls once at the top and leaves item detail " +
        "to `GET /api/study/items/{id}`.",
    },
    preview: {
      type: "boolean",
      default: false,
      description:
        "Dry run (the LLM log page's Preview): the response is the same, but no daily snapshot is saved " +
        "and the call isn't logged.",
    },
    renshuu: {
      type: "boolean",
      default: true,
      description:
        "Read today's Renshuu numbers (two calls to renshuu.org) and record the day's snapshot. " +
        "`false` skips both and returns `renshuu: null`.",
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
      description:
        "The learner's own answer, verbatim. Never your answer, and never a corrected version.",
    },
    feedback: {
      type: "object",
      description:
        "Only when the learner asked you to check the answer. Stored as the answer's correction, which the " +
        "learner reviews in TripTap like any other correction. Omit it to save the bare answer.",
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
    verbose: dailyOptionsQuery.properties.verbose,
  },
} as const;

const studyGoalSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title"],
  properties: {
    id: {
      type: "string",
      description:
        "Keep an existing goal's id (from daily-options `goals`); omit it for a new goal.",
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
      description:
        "Grammar point ids from `GET /api/grammar-points?status=settled&q=`. Unknown ids are refused.",
    },
    resources: {
      type: "array",
      items: goalResourceSchema,
      description:
        "Bookmark resources the goal works through, optionally narrowed to sections " +
        "(ids from `GET /api/bookmarks/:id/reading`).",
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
      description:
        "The whole ordered list: the first is the main goal, the rest are sub goals. An empty list clears them.",
    },
  },
} as const;

const planQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    tzOffsetMinutes,
    date: dailyOptionsQuery.properties.date,
    limit: dailyOptionsQuery.properties.limit,
    verbose: dailyOptionsQuery.properties.verbose,
  },
} as const;

const commitPlanBody = {
  type: "object",
  required: ["optionIds"],
  additionalProperties: false,
  properties: {
    optionIds: {
      type: "array",
      minItems: 1,
      maxItems: 30,
      items: {
        type: "string",
        minLength: 1,
      },
      description:
        "Ids from the latest daily-options: `options[].id`, `fixed.dueSheets[].id` or " +
        "`fixed.carriedOver[].id`, in the order to do them.",
    },
    exclusions: {
      ...lineupExclusionsSchema,
      description:
        'Optional: replace today\'s exclusions (e.g. `mediaTypes: ["Book"]` when away from home) before ' +
        "the ids are resolved. The ids must then come from a daily-options call made with the same exclusions.",
    },
    replace: {
      type: "boolean",
      default: false,
      description: "True replaces today's plan; the default appends, skipping ids already in it.",
    },
  },
} as const;

const updatePlanItemBody = {
  type: "object",
  additionalProperties: false,
  minProperties: 1,
  properties: {
    done: {
      type: "boolean",
      description: "Tick (true) or untick (false).",
    },
    deferTo: {
      type: "string",
      pattern: "^\\d{4}-\\d{2}-\\d{2}$",
      description: '"Not today": the day (YYYY-MM-DD, after today) to move it to.',
    },
  },
} as const;

const sheetParams = {
  type: "object",
  required: ["id"],
  properties: {
    id: {
      type: "string",
      format: "uuid",
    },
  },
} as const;

const itemParams = {
  type: "object",
  required: ["id"],
  properties: {
    id: {
      type: "string",
      minLength: 1,
      description: "A plan item, daily task, scheduled task or carried-over item id.",
    },
  },
} as const;

const followUpParams = {
  type: "object",
  required: ["id"],
  properties: {
    id: {
      type: "string",
      minLength: 1,
      maxLength: 300,
      description:
        "Any id in the daily options: an option, plan item, carried-over item, daily or scheduled task, or a goal resource's `itemId`.",
    },
  },
} as const;

const followUpQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    tzOffsetMinutes,
    date: dailyOptionsQuery.properties.date,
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
      description:
        'TripTap\'s public origin, e.g. `http://host.tailnet.ts.net:3002`, including the sub-path when it is served under one (`https://host/triptap`); no trailing slash needed. Null or "" clears it.',
    },
  },
} as const;

/**
 * The origin the caller reached TripTap at, from a reverse proxy's `X-Forwarded-Host` — a link
 * fallback when no public base URL is configured. The plain `Host` is not used: behind the gateway it
 * is the internal middleware address. Empty (relative links) when no proxy reported one. Under a
 * sub-path deployment the gateway's `X-Forwarded-Prefix` (e.g. `/triptap`) is appended.
 */
function requestOrigin(req: FastifyRequest): string {
  const host = String(req.headers["x-forwarded-host"] ?? "")
    .split(",")[0]
    .trim();
  if (!host) return "";
  const proto = String(req.headers["x-forwarded-proto"] ?? "https")
    .split(",")[0]
    .trim();
  return `${proto}://${host}${forwardedPrefix(req)}`;
}

/**
 * Log every LLM-facing call (see `isLoggedStudyPath`) with its request and response bodies. Registered
 * on the root instance so it also sees the bookmark reading-state proxy routes.
 */
export function registerStudyCallLog(app: FastifyInstance): void {
  const responses = new WeakMap<FastifyRequest, unknown>();
  app.addHook("onSend", async (req, _reply, payload) => {
    const [path, query] = req.url.split("?");
    if (isLoggedStudyPath(path) && !isPreviewQuery(query)) responses.set(req, payload);
    return payload;
  });
  app.addHook("onResponse", async (req, reply) => {
    const [path, query] = req.url.split("?");
    if (!isLoggedStudyPath(path) || isPreviewQuery(query)) return;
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
  app.get(
    "/api/study/daily-options",
    {
      schema: {
        tags: ["study"],
        summary:
          "Everything an LLM needs to propose today's study: status, goals, fixed items, ranked options, paths",
        description: [
          "**The starting point for planning a study day.** Read-only; call it once per conversation (or after a write) " +
            "rather than browsing other endpoints. TripTap is the engine: it has already ranked, filtered and explained " +
            "every item. Your job is to present and narrow the choice, not to re-rank or invent items.",
          "",
          "- `status`: today's XP, the daily XP goal, streak, XP per learning area, and `lowestArea` (the most neglected one).",
          "- `goals`: the learner's main goal and sub goals, each with its grammar points and attached resources and " +
            "section counts. They are deliberately **not** merged into `options`: match options to goals " +
            "yourself. `goalStatus`: if `noGoal`, suggest setting one; " +
            "`streakDays` counts days in a row with progress on the main goal, and at `streakReached` (5) ask whether it's " +
            "done and offer to advance to `next`.",
          "- `fixed`: shown regardless of what you pick. `dueSheets` are exercises with a due date within 7 days (at most 2, " +
            "soonest first) that have no attempt at all: any attempt, finished or not, dated or not, drops a sheet out; `questionOfTheDay` is the " +
            "next exercise question to ask (null when the queue is empty); `dailyTasks`, `scheduledToday` and `carriedOver` " +
            "carry a `done` flag.",
          "- `options`: the ranked pool, best first (`rank` 1 = the engine's strongest pick), excluding due sheets. Each has " +
            "structured `reasons` (`code` + `detail`; quote the detail rather than inventing a reason), an `estMinutes` " +
            "guess, and a `url` to do it in TripTap (long links are a short `/api/study/go/{id}` redirect).",
          "- `directUrl` (on every option, due sheet, daily/scheduled/carried-over task, plan item, goal resource and Renshuu " +
            "schedule): the item's own link in the app it comes from (a Renshuu or Bunpro lesson, the video, the book's page), " +
            'never shortened or redirected through TripTap. Use it for "open directly" links in reports. It is null when the ' +
            "item has no outside link (it is done in TripTap itself, e.g. a grammar note or an exercise with no textbook " +
            "bookmark): link `url` then.",
          "- `paths`: pre-built bundles (`light-day`, `neglected-area`, `keep-going`, `mixed`) of option ids; offer one or mix your own.",
          "- `lineup`: what is already locked into Today's plan. Do not propose replacing it unless asked.",
          "",
          "**Building the plan from the chat:** once the learner agrees, commit their picks with `addToPlan` " +
            "(POST /api/study/plan with several `optionIds` at once). Afterwards tick items with `markDone` and move them " +
            "with `notToday` (both PATCH /api/study/plan/items/{id}); daily and scheduled tasks and carried-over items work " +
            "the same way.",
          "- `renshuu`: today's Renshuu numbers: `todayVocab` against `dailyVocabTarget` (`vocabRemaining` to go), " +
            "`dueToday` summed, and the configured `schedules` (due and new today, a renshuu.org `url`, repeated as `directUrl`). Null when no " +
            "key is set or Renshuu didn't answer. Renshuu is studied on renshuu.org; nothing here writes to it.",
          "- `signals`: machine-readable notes to mention (e.g. no goal set, a 5-day goal streak). Renshuu ones: " +
            "`renshuu-vocab-target` (under the daily target), `renshuu-load` (warn: the load schedule's due reviews " +
            "haven't gone down for 3 days, so suggest fewer new words), `renshuu-new-word-spike` (warn: 50+ more vocab " +
            "studied than at the last snapshot, so suggest reinforcing), `renshuu-unavailable`, `renshuu-not-configured`. " +
            "The trends come from a daily snapshot this call records (the first reading of the day keeps the due counts).",
          "",
          "**`actions` (top level) are ready-made calls, listed once.** Each has `method`, `path` (prefix it with " +
            "`apiBaseUrl`; replace `{id}` with an item id), an example `body` and a `note` on when to use it. When the " +
            "learner did something, call `followUp` (GET /api/study/items/{id}) for that item: it returns the item's full " +
            "detail and its pre-filled calls (log the session, mark book sections done, set Content Status, answer an " +
            "exercise). Replace `<placeholders>` and send them as is; do not search the API for another way. Writes " +
            "happen only after the learner did the thing or asked you to. `verbose=true` returns the older full shape, with " +
            "every item's calls inline.",
          "",
          "`url` and `apiBaseUrl` come from the `study.publicBaseUrl` setting; when it is unset they fall back to the " +
            "forwarded host, or are relative.",
        ].join("\n"),
        querystring: dailyOptionsQuery,
      },
      config: dailyOptionsDocs,
    },
    async req => {
      const query = req.query as {
        tzOffsetMinutes: number;
        date?: string;
        limit: number;
        renshuu: boolean;
        verbose: boolean;
        preview: boolean;
      };
      return getDailyStudyOptions({
        ...query,
        fallbackBaseUrl: requestOrigin(req),
      });
    },
  );

  app.get(
    "/api/study/items/:id",
    {
      schema: {
        tags: ["study"],
        summary: "One item's full detail and pre-filled calls (the `followUp` action)",
        description: [
          "Call this when the learner says they did (or are about to do) an item from daily-options. It returns the " +
            "item's full resource and section detail and every pre-filled call for it: `logSession` (reading, listening, " +
            "shadowing, drills), `markSectionDone` / `markSectionsDoneUpTo` / `setContentStatus` / `readingState` for a " +
            "book or video, `getSlots` / `answerSlot` for an exercise, and the plan ticks. Replace `<placeholders>` and " +
            "send them as is.",
          "",
          "The id can be an option, a plan item, a carried-over item, a daily or scheduled task, or a goal resource's " +
            "`itemId`; `source` says which. **404** when nothing today has that id (fetch daily-options again).",
        ].join("\n"),
        params: followUpParams,
        querystring: followUpQuery,
      },
      config: studyItemDocs,
    },
    async (req, reply) => {
      const query = req.query as { tzOffsetMinutes: number; date?: string };
      const item = await getStudyItem(
        {
          ...query,
          limit: 20,
          fallbackBaseUrl: requestOrigin(req),
        },
        (req.params as { id: string }).id,
      );
      if (!item)
        return reply.code(404).send({
          message: "Nothing today has that id. Fetch daily-options again.",
        });
      return item;
    },
  );

  app.get(
    "/api/study/go/:id",
    {
      schema: {
        tags: ["study"],
        summary: "Short link: redirect to an item's page in TripTap",
        description:
          "The compact daily options use `/api/study/go/{id}` in place of long page links (a reading link " +
          "carries the book's title, URL and section). Opening it redirects (302) to the item's full link; **404** " +
          "when nothing today has that id.",
        params: followUpParams,
        querystring: followUpQuery,
      },
    },
    async (req, reply) => {
      const query = req.query as { tzOffsetMinutes: number; date?: string };
      const item = await getStudyItem(
        {
          ...query,
          limit: 20,
          fallbackBaseUrl: requestOrigin(req),
        },
        (req.params as { id: string }).id,
      );
      if (!item?.url)
        return reply
          .code(404)
          .type("text/plain")
          .send("That study item isn't on today's list any more.");
      return reply.redirect(item.url);
    },
  );

  // `/api/study/answer` is the general name; the daily-question path predates it and stays for old prompts.
  for (const path of ["/api/study/answer", "/api/study/daily-question/answer"])
    app.post(
      path,
      {
        schema: {
          tags: ["study"],
          summary:
            path === "/api/study/answer"
              ? "Save an answer to any exercise slot (and optional feedback as its correction)"
              : "Same as POST /api/study/answer (the older Question-of-the-Day path)",
          description: [
            "Saves the learner's answer to one slot of an exercise: the Question of the Day (its `answer` / " +
              "`answerWithCorrection` actions are pre-filled) or any slot of a due exercise (slot ids from " +
              "GET /api/study/sheets/:id/slots, via a due sheet's `answerSlot` action).",
            "",
            "The answer goes into the sheet's working (incomplete) attempt, which is started on the first answer. Answering " +
              "the same slot again overwrites that slot's answer. Returns the saved attempt (answer sheet).",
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
      },
      async (req, reply) => {
        const { tzOffsetMinutes: offset } = req.query as { tzOffsetMinutes: number };
        try {
          return await answerStudyQuestion(
            req.body as AnswerStudyQuestionInput,
            calendarDateAt(new Date(), offset),
          );
        } catch (err) {
          if (err instanceof StudyAnswerError) {
            return reply.code(err.statusCode).send({
              message: err.message,
            });
          }
          throw err;
        }
      },
    );

  /** Re-read the day after a goals write, so the caller gets the refreshed `goals` and `goalStatus`. */
  const refreshedOptions = (req: FastifyRequest) => {
    const query = req.query as { tzOffsetMinutes: number; limit: number };
    return getDailyStudyOptions({
      ...query,
      fallbackBaseUrl: requestOrigin(req),
    });
  };

  app.put(
    "/api/study/goals",
    {
      schema: {
        tags: ["study"],
        summary: "Set the learner's goals: the whole ordered list, first is main (at most 3)",
        description: [
          "Replaces every goal. The first goal is the **main** goal; up to two more are **sub goals** queued behind it.",
          "Interpret the learner's request, look up grammar points (`GET /api/grammar-points?status=settled&q=`) and " +
            "resources (`GET /api/bookmarks/:id/reading` for section ids), and confirm with the learner when anything is " +
            "ambiguous. Then send the whole list; to keep an existing goal, send it back with its `id`. The " +
            "`goals.actions.setGoals` action in daily-options is pre-filled with the current list.",
          "",
          "- **400**: more than 3 goals (tell the learner to drop or finish one), a missing title, or `Unknown grammar " +
            "point ids`.",
          "",
          "Returns the refreshed daily options.",
        ].join("\n"),
        querystring: goalsQuery,
        body: setGoalsBody,
      },
      config: setGoalsDocs,
    },
    async (req, reply) => {
      try {
        await setStudyGoals(req.body as SetStudyGoalsInput);
      } catch (err) {
        if (err instanceof StudyGoalsError) {
          return reply.code(err.statusCode).send({
            message: err.message,
          });
        }
        throw err;
      }
      return refreshedOptions(req);
    },
  );

  app.post(
    "/api/study/goals/advance",
    {
      schema: {
        tags: ["study"],
        summary: "Finish the main goal: archive it and promote the first sub goal",
        description:
          "Only call this when the learner says the main goal is done (`goalStatus.streakReached` is a cue to " +
          "ask, never a reason to advance on your own). The finished goal moves to the profile's `completedGoals`. " +
          "**409** when there is no goal. Returns the refreshed daily options.",
        querystring: goalsQuery,
      },
      config: advanceGoalDocs,
    },
    async (req, reply) => {
      try {
        await advanceStudyGoal();
      } catch (err) {
        if (err instanceof StudyGoalsError) {
          return reply.code(err.statusCode).send({
            message: err.message,
          });
        }
        throw err;
      }
      return refreshedOptions(req);
    },
  );

  /** Map a plan rule's refusal (400/404) to its status; anything else is a real error. */
  const planError = (err: unknown, reply: FastifyReply) => {
    if (err instanceof StudyPlanError || err instanceof StudyAnswerError) {
      return reply.code(err.statusCode).send({
        message: err.message,
      });
    }
    throw err;
  };

  app.post(
    "/api/study/plan",
    {
      schema: {
        tags: ["study"],
        summary: "Commit chosen options to today's plan (the Today page's \"+\")",
        description: [
          "Locks the learner's picks into Today's plan, exactly as adding them on the Today page would. Send option ids " +
            "from the latest daily-options (`options`, `fixed.dueSheets`, `fixed.carriedOver`) in the order to do them; " +
            "a carried-over item leaves the carried-over list as it joins. Only commit what the learner agreed to.",
          "",
          "The default appends and skips ids already in the plan; `replace: true` starts the day's plan over. An earlier " +
            "day's unfinished items are carried over first, as on the Today page.",
          "",
          "- **400**: an unknown option id (ids change when the data does: fetch daily-options again), or a malformed body.",
          "",
          "Returns the refreshed daily options; the committed items are in `lineup.items` (tick them with `markDone`, move them with `notToday`).",
        ].join("\n"),
        querystring: planQuery,
        body: commitPlanBody,
      },
      config: commitPlanDocs,
    },
    async (req, reply) => {
      const query = req.query as { tzOffsetMinutes: number; date?: string; limit: number };
      try {
        return await commitStudyPlan(
          {
            ...query,
            fallbackBaseUrl: requestOrigin(req),
          },
          req.body as CommitStudyPlanInput,
        );
      } catch (err) {
        return planError(err, reply);
      }
    },
  );

  app.patch(
    "/api/study/plan/items/:id",
    {
      schema: {
        tags: ["study"],
        summary: 'Tick off or defer ("Not today") one item of today\'s plan or tasks',
        description: [
          "Finds the id in today's plan, then the daily tasks, today's scheduled tasks and the carried-over items. Use " +
            "the `markDone` / `notToday` actions on those items in daily-options. Tick only what the learner did (their " +
            "word or a screenshot).",
          "",
          "- `done`: ticks or unticks. For a carried-over item, `done: true` drops it as finished.",
          "- `deferTo`: moves it to a later day, where it comes back as carried over (a scheduled task is rescheduled). " +
            "Daily tasks recur, so they can't be deferred.",
          "",
          "- **404**: no item with that id today. **400**: neither field, `deferTo` not after today, or deferring a daily task.",
          "",
          "Returns the refreshed daily options.",
        ].join("\n"),
        params: itemParams,
        querystring: planQuery,
        body: updatePlanItemBody,
      },
      config: updatePlanItemDocs,
    },
    async (req, reply) => {
      const query = req.query as { tzOffsetMinutes: number; date?: string; limit: number };
      const { id } = req.params as { id: string };
      try {
        return await updateStudyPlanItem(
          {
            ...query,
            date: query.date ?? calendarDateAt(new Date(), query.tzOffsetMinutes),
            fallbackBaseUrl: requestOrigin(req),
          },
          id,
          req.body as UpdateStudyPlanItemInput,
        );
      } catch (err) {
        return planError(err, reply);
      }
    },
  );

  app.get(
    "/api/study/sheets/:id/slots",
    {
      schema: {
        tags: ["study"],
        summary: "An exercise's answerable slots, with the working attempt's answers",
        description:
          "Every slot (id, label, printed text, multiple-choice options) of a question sheet in order, with the " +
          "answer already in the working attempt (null when unanswered). Walk the learner through the unanswered ones " +
          "and save each with POST /api/study/answer. `complete: true` means it's already finished (answering returns " +
          "409). **404** when the sheet doesn't exist.",
        params: sheetParams,
      },
      config: sheetSlotsDocs,
    },
    async (req, reply) => {
      try {
        return await getStudySheetSlots((req.params as { id: string }).id);
      } catch (err) {
        return planError(err, reply);
      }
    },
  );

  app.get(
    "/api/study/log",
    {
      schema: {
        tags: ["study"],
        summary: "The LLM call log, newest first",
        description:
          "Every `/api/study/*` call and bookmark reading-state write-back, with request and response bodies, kept " +
          "30 days. For debugging what an agent did; agents do not need to read it.",
        querystring: logQuery,
      },
      config: studyLogDocs,
    },
    async req => {
      const { path, since, limit } = req.query as { path?: string; since?: string; limit: number };
      return listStudyCalls({
        pathPrefix: path || undefined,
        since: since ? new Date(since) : undefined,
        limit,
      });
    },
  );

  app.get(
    "/api/settings/study",
    {
      schema: {
        tags: ["settings"],
        summary: "The study API settings (public base URL)",
      },
      config: studySettingsDocs,
    },
    async () => getStudySettings(),
  );

  app.patch(
    "/api/settings/study",
    {
      schema: {
        tags: ["settings"],
        summary: "Update the study API settings",
        description:
          "Sets the public base URL that `url`s and `apiBaseUrl` in daily-options are built from. `null` or " +
          "an empty string clears it; an omitted field is left as is.",
        body: updateStudySettingsBody,
      },
      config: updateStudySettingsDocs,
    },
    async req => updateStudySettings(req.body as UpdateStudySettingsInput),
  );
}
