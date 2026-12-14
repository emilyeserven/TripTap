/**
 * Documentation-only response schemas for the LLM study API (`routes/study.ts`). They mirror the
 * wire types in `types/src/study-options.ts` and `types/src/answer-sheet.ts`; see `./docs.ts` for
 * why they are not real response schemas.
 */

import type { DocResponsesConfig } from "@/routes/schemas/docs";

import {
  arr,
  bool,
  errorResponse,
  int,
  nullableStr,
  num,
  obj,
  str,
  validationError,
} from "@/routes/schemas/docs";

const strings = (description: string) =>
  arr(description, {
    type: "string",
  });

const action = obj("A ready-made API call. Fill in `<placeholders>` in `body` and send it.", {
  name: str(
    "What it does, e.g. `addToPlan`, `markDone`, `notToday`, `markSectionDone`, `logSession`, `answerSlot`.",
  ),
  method: str("HTTP method: GET, POST, PUT or PATCH."),
  path: str("Same-origin API path; prefix it with the response's `apiBaseUrl`."),
  body: obj("A filled-in example body (absent for GETs).", {}),
  note: str("When to use it and what to change in `body`."),
});
const actions = arr("Ready-made calls to act on this item from the chat.", action);

const directUrl = nullableStr(
  "The item's own link in the app it comes from (a Renshuu or Bunpro lesson, the video, " +
    'the book\'s page), never a TripTap redirect: use it for "open directly" links. Null when the item has no ' +
    "outside link (it is done in TripTap itself, or its bookmark has no URL); use `url` then.",
);

const reason = obj("Why the engine proposed an option.", {
  code: str(
    "One of `due`, `lowest-area`, `area`, `basket`, `favorite`, `started`, `content-status`, `goal`, `drill`.",
  ),
  detail: str("A human-readable explanation; quote it rather than inventing a reason."),
});

const option = obj("One proposed thing to do today.", {
  id: str(
    "Stable id, the same as on the Today page (`section-…`, `resource-…`, `due-…`, `area-…`, `drill-nudge`, …).",
  ),
  kind: str("Suggestion kind: `due-sheet`, `area`, `starred-grammar`, `goal` or `custom`."),
  area: nullableStr(
    "Learning area it trains (`Speaking`, `Listening`, `Reading`, `Writing`, `Grammar`, `Vocabulary`), or null.",
  ),
  title: str("What to tell the learner."),
  url: str(
    "Link to do it in TripTap (absolute when a public base URL is configured). Long links are a short `/api/study/go/{id}` redirect.",
  ),
  directUrl: directUrl,
  estMinutes: int("Rough time it takes; a per-kind guess."),
  rank: int("1-based position in the ranked pool; lower is the engine's stronger pick."),
  reasons: arr("Why it was proposed.", reason),
  resource: obj(
    "The bookmark resource behind it, or null. `followUp` has its full detail.",
    {
      id: str("Bookmark id."),
      title: str("Resource title."),
    },
    true,
  ),
  section: obj(
    "The section to do, for a section pick; else null.",
    {
      id: str("Section id in the Bookmarks app."),
      label: str("Section name."),
    },
    true,
  ),
  grammar: arr(
    "Grammar the item is tagged with.",
    obj("A grammar tag.", {
      id: str("Grammar term or note id."),
      title: str("Grammar title."),
    }),
  ),
  sessionType: nullableStr("Session kind it opens (reading, listening, shadowing, …), or null."),
});

const fixedItem = obj(
  "A fixed item for today. Its calls: `markDone` / `notToday` from the top-level `actions`, the rest from `followUp`.",
  {
    id: str("Item id."),
    title: str("What it is."),
    done: bool("Whether it is already done today."),
    url: str("Link to it in TripTap."),
    directUrl: directUrl,
  },
);

const questionOfTheDay = obj(
  "The next exercise question to ask, or null when the queue is empty.",
  {
    questionSheetId: str("The exercise (question sheet) id. Pass it to the answer endpoint."),
    questionSheetTitle: str("Exercise title."),
    answerSheetId: nullableStr(
      "The working attempt the answer goes into; null when the first answer will start one.",
    ),
    slotId: str("The answer slot. Pass it to the answer endpoint unchanged."),
    context: arr(
      "Ancestor instructions, outermost first. Show these before the question.",
      obj("One step.", {
        label: str("Label, e.g. `Part 2` or `(a)`."),
        text: nullableStr("Instruction text."),
      }),
    ),
    label: str("The question's label, e.g. `3`."),
    text: nullableStr("The question text."),
    choices: {
      ...strings("Multiple-choice options, or null for free text."),
      nullable: true,
    },
    remaining: int("Questions left in the queue after this one."),
    url: str("Link to the Today page."),
    actions,
  },
  true,
);

const goal = obj("A learner goal, resolved.", {
  id: str("Goal id. Keep it when sending the goal back to `PUT /api/study/goals`."),
  title: str("Goal title."),
  notes: nullableStr("Free-text detail."),
  learningAreas: strings("Learning areas it targets."),
  grammarPointIds: strings(
    "Grammar point ids it covers (`GET /api/grammar-points?q=` finds them).",
  ),
  role: str("`main` or `sub`."),
  grammarPoints: arr(
    "Its grammar points.",
    obj("One grammar point.", {
      id: str("Grammar point id."),
      title: nullableStr("Title, or null when the id no longer names a point."),
      status: nullableStr("`settled`, `new`, `merged` or `dropped`; null when missing."),
      url: str("Link to the point in TripTap."),
    }),
  ),
  resources: arr(
    "Attached bookmark resources, with progress.",
    obj("One resource.", {
      itemId: str("Pass to `followUp` (`GET /api/study/items/{id}`) for its sections and calls."),
      resourceId: str("Bookmark id."),
      title: nullableStr("Title, or null when the bookmarks app is unreachable."),
      directUrl: nullableStr(
        "Where to continue in the resource's own app: the next unfinished attached section's link, " +
          "else the bookmark's link; null when neither has one.",
      ),
      contentStatus: nullableStr("Content Status in the bookmarks app."),
      progress: {
        ...obj("Progress, or null.", {
          current: num("Current."),
          total: num("Total."),
        }),
        nullable: true,
      },
      sectionsTotal: int(
        "How many sections are attached (every section when the whole resource is).",
      ),
      sectionsDone: int("How many of them are done."),
      nextSectionId: nullableStr("The first attached section not yet done."),
    }),
  ),
  streakDays: int("Consecutive learning days with progress on this goal."),
  progressToday: bool("Whether this goal has progress today."),
});

const dailyOptions = obj(
  "Everything needed to propose today's study (the compact shape; `verbose=true` adds every item's calls and full detail).",
  {
    detail: str("`compact` (the default) or `full` (`verbose=true`)."),
    actions: arr(
      "Every call, once. Replace `{id}` in `path` with an item id and `<placeholders>` in `body`.",
      action,
    ),
    date: str("The calendar day (YYYY-MM-DD) in the caller's time zone."),
    generatedAt: str("When this was built (ISO timestamp)."),
    apiBaseUrl: str(
      "Prefix for every `actions[].path`; empty when unconfigured (then paths are relative).",
    ),
    appBaseUrl: str("Base of every `url`."),
    status: obj("Where the learner stands today.", {
      todayXp: num("XP earned today."),
      dailyXpGoal: {
        ...num("Daily XP goal, or null when unset."),
        nullable: true,
      },
      streak: {
        ...int("Current streak in days, or null."),
        nullable: true,
      },
      areaXp: arr(
        "XP per learning area.",
        obj("One area.", {
          area: str("Learning area."),
          xp: num("XP in that area."),
        }),
      ),
      lowestArea: nullableStr("The most neglected learning area."),
    }),
    goals: obj("The learner's goals, kept apart from `options` on purpose: match them yourself.", {
      main: {
        ...goal,
        nullable: true,
        description: "The main goal, or null.",
      },
      subs: arr("Sub goals, queued behind the main one in order.", goal),
    }),
    goalStatus: obj("Goal hints.", {
      noGoal: bool("True when no goal is set: suggest setting one."),
      streakDays: int(
        "Consecutive learning days with progress on the main goal. Today counts once it has some.",
      ),
      streakReached: bool(
        "True at 5 or more: ask whether the main goal is done, and offer to advance.",
      ),
      progressToday: bool("Whether the main goal has progress today."),
      next: {
        ...obj("The sub goal that would become main on advancing.", {
          id: str("Goal id."),
          title: str("Goal title."),
        }),
        nullable: true,
      },
    }),
    fixed: obj("Shown regardless of what you pick.", {
      dueSheets: arr(
        "Exercises due soon with no attempt yet, finished or not (at most 2, soonest first).",
        option,
      ),
      questionOfTheDay,
      dailyTasks: arr("Recurring daily tasks (e.g. flashcards).", fixedItem),
      scheduledToday: arr("Tasks scheduled for today.", fixedItem),
      carriedOver: arr("Unfinished items carried over from an earlier day.", fixedItem),
    }),
    options: arr(
      "The ranked pool (top `limit`, 20 by default), best first, excluding due sheets.",
      option,
    ),
    paths: arr(
      "Pre-built bundles of option ids.",
      obj("One bundle.", {
        id: str("`light-day`, `neglected-area`, `keep-going` or `mixed`."),
        label: str("Display label."),
        optionIds: strings("Option ids in the bundle."),
        estMinutes: int("Total estimated minutes."),
      }),
    ),
    lineup: obj("What is already locked into Today's plan (empty `items` when nothing is).", {
      date: str("The day it was built for."),
      items: arr(
        "Planned items.",
        obj("One planned item.", {
          id: str("Item id (matches an option id when it came from one)."),
          kind: str("Suggestion kind (same values as an option's `kind`)."),
          area: nullableStr("Learning area."),
          title: str("Title."),
          done: bool("Whether it is done."),
          url: str("Link to do it in TripTap."),
          directUrl: directUrl,
        }),
      ),
      exclusions: obj("What the learner excluded from today's suggestions.", {
        mediaTypes: strings("Media types to avoid (e.g. `Book` when away from home)."),
        sessionTypes: strings("Session types to avoid."),
        learningAreas: strings("Learning areas to avoid."),
        complexityMin: {
          ...num("Lowest complexity to allow, or null."),
          nullable: true,
        },
        complexityMax: {
          ...num("Highest complexity to allow, or null."),
          nullable: true,
        },
      }),
    }),
    renshuu: obj(
      "Today's Renshuu numbers, or null when no key is set, Renshuu didn't answer, or `renshuu=false`.",
      {
        todayVocab: int("Vocab questions answered on Renshuu today."),
        dailyVocabTarget: int("The daily vocab target (Settings)."),
        vocabRemaining: int("Vocab questions left to reach the target; 0 once it's met."),
        totalVocab: {
          ...int("Lifetime vocab terms studied, or null when Renshuu didn't send it."),
          nullable: true,
        },
        dueToday: int("Due reviews summed over `schedules`."),
        schedules: arr(
          "The reported schedules (Settings; all unfrozen ones when none are configured).",
          obj("One schedule.", {
            id: str("Renshuu schedule id."),
            name: str("The configured label, or Renshuu's name."),
            dueToday: int("Terms due for review today."),
            newToday: int("New terms scheduled for today."),
            isLoadSchedule: bool("True for the schedule the `renshuu-load` signal watches."),
            url: str(
              "Where to study it on renshuu.org (already direct, never a TripTap redirect).",
            ),
            directUrl: str("The same renshuu.org link, so every study item has a `directUrl`."),
          }),
        ),
      },
      true,
    ),
    signals: arr(
      "Notes to mention to the learner.",
      obj("One signal.", {
        code: str("Machine-readable code."),
        severity: str("`info` or `warn`."),
        message: str("What to say."),
      }),
    ),
  },
);

const studyItem = obj("One item with its full detail and pre-filled calls.", {
  id: str("The id asked for."),
  source: str(
    "Where it was found: `lineup`, `carried-over`, `option`, `daily-task`, `scheduled` or `goal-resource`.",
  ),
  title: str("Title."),
  url: nullableStr("The full TripTap link (a goal resource's own link)."),
  directUrl: directUrl,
  done: {
    ...bool("Done today, or null for options and goal resources."),
    nullable: true,
  },
  resource: obj(
    "The bookmark resource behind it, or null.",
    {
      id: str("Bookmark id: use it with the `/api/bookmarks/{id}/…` reading-state routes."),
      title: str("Resource title."),
      url: nullableStr("Resource URL."),
      mediaType: nullableStr("Media type, e.g. `Book`."),
      materialTypes: strings("Material types (e.g. textbook, graded reader)."),
      learningAreas: strings("Learning areas the resource is tagged with."),
      complexity: obj(
        "Difficulty range, or null.",
        {
          min: num("Lowest complexity."),
          max: num("Highest complexity."),
        },
        true,
      ),
      contentStatus: nullableStr("Content Status in the Bookmarks app, e.g. `reading`."),
      progress: obj(
        "Numeric progress, or null.",
        {
          current: num("Current value."),
          total: num("Total."),
        },
        true,
      ),
    },
    true,
  ),
  section: obj(
    "The section to do, for a section pick; else null.",
    {
      id: str("Section id in the Bookmarks app."),
      label: str("Section name."),
      startValue: nullableStr("Where it starts."),
      endValue: nullableStr("Where it ends."),
    },
    true,
  ),
  actions: arr(
    "Every pre-filled call for it: plan ticks, `logSession`, `markSectionDone`, `markSectionsDoneUpTo`, `setContentStatus`, `readingState`, `getSlots`, `answerSlot`, …",
    action,
  ),
});

export const studyItemDocs: DocResponsesConfig = {
  docResponses: {
    200: studyItem,
    400: validationError,
    404: errorResponse("Nothing today has that id. Fetch daily-options again."),
  },
};

export const dailyOptionsDocs: DocResponsesConfig = {
  docResponses: {
    200: dailyOptions,
    400: validationError,
  },
};

const answerEntry = obj("One answered slot.", {
  slotId: str("The slot."),
  value: str("The learner's answer."),
  correct: {
    ...bool("Marked correct/incorrect, or null when unchecked."),
    nullable: true,
  },
  correction: nullableStr("The corrected answer."),
  reasoning: nullableStr("Why it was wrong."),
  intendedMeaning: nullableStr("What the learner meant."),
  actualMeaning: nullableStr("What the answer actually says."),
  marks: {
    ...arr("Learner-marked spans of `value`, or null.", obj("A span.", {})),
    nullable: true,
  },
});

/** `AnswerSheet` (an attempt), documented for `/docs`. */
export const answerSheetSchema = obj("An attempt at an exercise.", {
  id: str("Attempt (answer sheet) id."),
  questionSheetId: str("The exercise it answers."),
  title: nullableStr("Title, usually the exercise's."),
  date: nullableStr("The day it is assigned to (ISO), or null when undated."),
  entries: arr("Every answered slot.", answerEntry),
  hiddenPartIds: {
    ...strings("Question parts hidden for this attempt, or null."),
    nullable: true,
  },
  createdAt: str("Created (ISO)."),
  updatedAt: str("Last changed (ISO)."),
});

export const answerDocs: DocResponsesConfig = {
  docResponses: {
    200: {
      ...answerSheetSchema,
      description: "Saved. The working attempt, with this answer (and any feedback) in its slot.",
    },
    400: validationError,
    404: errorResponse("`Question sheet not found`, or `Slot … is not on this sheet`."),
    409: errorResponse(
      "`This sheet already has a complete attempt`: nothing left to answer. Fetch daily-options again.",
    ),
  },
};

export const studyLogDocs: DocResponsesConfig = {
  docResponses: {
    200: arr(
      "Logged calls, newest first.",
      obj("One logged call.", {
        id: str("Log entry id."),
        createdAt: str("When the call was made (ISO)."),
        method: str("HTTP method."),
        path: str("Request path."),
        query: nullableStr("Query string, without `?`."),
        requestBody: obj("The request body as sent (any JSON), or null.", {}, true),
        responseBody: obj("The response body (any JSON), or null.", {}, true),
        statusCode: int("Response status."),
        durationMs: num("How long it took."),
      }),
    ),
    400: validationError,
  },
};

const studySettings = obj("The study API settings.", {
  publicBaseUrl: nullableStr(
    "The public base URL used for `url`s and `apiBaseUrl`, or null when unset.",
  ),
});

export const studySettingsDocs: DocResponsesConfig = {
  docResponses: {
    200: studySettings,
  },
};

export const updateStudySettingsDocs: DocResponsesConfig = {
  docResponses: {
    200: {
      ...studySettings,
      description: "The saved settings.",
    },
    400: validationError,
  },
};

export const setGoalsDocs: DocResponsesConfig = {
  docResponses: {
    200: {
      ...dailyOptions,
      description: "Saved. The refreshed daily options, with the new `goals` and `goalStatus`.",
    },
    400: errorResponse(
      "Malformed body, more than 3 goals, or `Unknown grammar point ids: …` (look them up with `q`).",
    ),
  },
};

export const advanceGoalDocs: DocResponsesConfig = {
  docResponses: {
    200: {
      ...dailyOptions,
      description:
        "Advanced. The refreshed daily options: the old main goal is archived and the next is main.",
    },
    400: validationError,
    409: errorResponse("`There is no main goal to advance.`"),
  },
};

export const commitPlanDocs: DocResponsesConfig = {
  docResponses: {
    200: {
      ...dailyOptions,
      description: "Committed. The refreshed daily options, with the items in `lineup.items`.",
    },
    400: errorResponse("Malformed body, or `Unknown option ids: …` (fetch daily-options again)."),
  },
};

export const updatePlanItemDocs: DocResponsesConfig = {
  docResponses: {
    200: {
      ...dailyOptions,
      description: "Updated. The refreshed daily options.",
    },
    400: errorResponse(
      "Neither `done` nor `deferTo`, `deferTo` not after today, or deferring a daily task.",
    ),
    404: errorResponse(
      "`No item … in today's plan, daily tasks, scheduled tasks or carried-over items.`",
    ),
  },
};

export const sheetSlotsDocs: DocResponsesConfig = {
  docResponses: {
    200: obj("An exercise's slots.", {
      questionSheetId: str("Question sheet id."),
      title: str("Its title."),
      answerSheetId: nullableStr(
        "The attempt answers go into; null until the first answer starts one.",
      ),
      complete: bool("True when it already has a complete attempt (answering returns 409)."),
      slots: arr(
        "Answerable slots, in order.",
        obj("One slot.", {
          id: str("Slot id: send it as `slotId`."),
          label: str("The slot's label, e.g. `3a`."),
          text: nullableStr("The printed question text, when the slot has its own."),
          choices: {
            ...strings("Multiple-choice options, or null for free text."),
            nullable: true,
          },
          answer: nullableStr("The answer already saved, or null."),
        }),
      ),
    }),
    400: errorResponse("The id is not a UUID."),
    404: errorResponse("`Question sheet not found`."),
  },
};
