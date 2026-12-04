import type { FastifyInstance } from "fastify";
import type {
  UpdateAttentionSettingsInput,
  UpdateBookmarksSettingsInput,
  UpdateDictionarySettingsInput,
  UpdateLearnerProfileInput,
  UpdateOcrSettingsInput,
  UpdateRenshuuSettingsInput,
  UpdateStartSettingsInput,
  UpdateXpSettingsInput,
} from "@sentence-bank/types";
import { ATTENTION_KINDS, XP_RATE_KEYS } from "@sentence-bank/types";
import {
  getAttentionSettings,
  getBookmarksSettings,
  getDictionarySettings,
  getLearnerProfile,
  getOcrSettings,
  getRenshuuSettings,
  getStartSettings,
  getXpSettings,
  updateAttentionSettings,
  updateBookmarksSettings,
  updateDictionarySettings,
  updateLearnerProfile,
  updateOcrSettings,
  updateRenshuuSettings,
  updateStartSettings,
  updateXpSettings,
} from "@/services/settings";
import { mediaStatus, testMediaConnection } from "@/services/media";

const updateOcrSettingsBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    ocrSpaceApiKey: {
      type: ["string", "null"],
    },
    googleVisionApiKey: {
      type: ["string", "null"],
    },
  },
} as const;

const bookmarksSourceSchema = {
  type: ["object", "null"],
  additionalProperties: false,
  required: ["kind", "id", "label"],
  properties: {
    kind: {
      type: "string",
      enum: ["tag", "taxonomy"],
    },
    id: {
      type: "string",
    },
    label: {
      type: "string",
    },
    termId: {
      type: ["string", "null"],
    },
    termLabel: {
      type: ["string", "null"],
    },
  },
} as const;

/** One mapped tag: `{ id, name }`. Shared by the learning-area and material-type maps. */
const mappedTagSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "name"],
  properties: {
    id: {
      type: "string",
    },
    name: {
      type: "string",
    },
  },
} as const;

/** The learning-area → tag map: keys are learning areas, values are `{ id, name }`. */
const learningAreaTagsSchema = {
  type: ["object", "null"],
  additionalProperties: false,
  properties: {
    Speaking: mappedTagSchema,
    Listening: mappedTagSchema,
    Reading: mappedTagSchema,
    Writing: mappedTagSchema,
    Grammar: mappedTagSchema,
    Vocabulary: mappedTagSchema,
  },
} as const;

/** The material-type → tag map: keys are material types, values are `{ id, name }`. */
const materialTypeTagsSchema = {
  type: ["object", "null"],
  additionalProperties: false,
  properties: {
    "Graded": mappedTagSchema,
    "Native": mappedTagSchema,
    "Sequential Material": mappedTagSchema,
    "Out-of-Order OK": mappedTagSchema,
  },
} as const;

/** The drill-tag → tag map: keys are drill tags, values are `{ id, name }`. */
const drillTagsSchema = {
  type: ["object", "null"],
  additionalProperties: false,
  properties: {
    Drills: mappedTagSchema,
  },
} as const;

/** The theory-tag → tag map: keys are theory tags, values are `{ id, name }`. */
const theoryTagsSchema = {
  type: ["object", "null"],
  additionalProperties: false,
  properties: {
    Theory: mappedTagSchema,
  },
} as const;

const updateBookmarksSettingsBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    endpointUrl: {
      type: ["string", "null"],
    },
    source: bookmarksSourceSchema,
    grammarSource: bookmarksSourceSchema,
    generalSource: bookmarksSourceSchema,
    resourceSource: bookmarksSourceSchema,
    learningAreaTags: learningAreaTagsSchema,
    materialTypeTags: materialTypeTagsSchema,
    drillTags: drillTagsSchema,
    theoryTags: theoryTagsSchema,
  },
} as const;

const updateRenshuuSettingsBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    apiKey: {
      type: ["string", "null"],
    },
  },
} as const;

/** A borrowed bookmark term reference on a goal (same shape the sentence forms store). */
const goalTermSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "name", "kind", "sourceId", "sourceLabel"],
  properties: {
    id: {
      type: "string",
    },
    name: {
      type: "string",
    },
    kind: {
      type: "string",
      enum: ["tag", "taxonomy"],
    },
    sourceId: {
      type: "string",
    },
    sourceLabel: {
      type: "string",
    },
    category: {
      type: "string",
      enum: ["vocabulary", "grammar", "general", "resource"],
    },
  },
} as const;

const learnerGoalSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "title", "learningAreas", "grammarTerms", "resourceTerms"],
  properties: {
    id: {
      type: "string",
    },
    title: {
      type: "string",
      minLength: 1,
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
    grammarTerms: {
      type: "array",
      items: goalTermSchema,
    },
    resourceTerms: {
      type: "array",
      items: goalTermSchema,
    },
  },
} as const;

const updateLearnerProfileBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    goals: {
      type: ["array", "null"],
      maxItems: 3,
      items: learnerGoalSchema,
    },
    dailyXpGoal: {
      type: ["number", "null"],
      minimum: 0,
    },
    dayStartHour: {
      type: ["integer", "null"],
      minimum: 0,
      maximum: 23,
    },
  },
} as const;

const learningAreaEnum = [
  "Speaking",
  "Listening",
  "Reading",
  "Writing",
  "Grammar",
  "Vocabulary",
] as const;

/** A snapshotted router-link params/search record: string values only. */
const stringRecordSchema = {
  type: "object",
  additionalProperties: {
    type: "string",
  },
} as const;

const lineupItemSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "kind", "title", "to", "done"],
  properties: {
    id: {
      type: "string",
    },
    kind: {
      type: "string",
      // Keep in sync with StartSuggestionKind; "custom" is a learner-authored lineup item.
      enum: ["due-sheet", "area", "starred-grammar", "goal", "custom"],
    },
    area: {
      type: ["string", "null"],
      enum: [...learningAreaEnum, null],
    },
    title: {
      type: "string",
      minLength: 1,
    },
    description: {
      type: ["string", "null"],
    },
    to: {
      type: "string",
      minLength: 1,
    },
    params: stringRecordSchema,
    search: stringRecordSchema,
    resourceId: {
      type: "string",
    },
    sectionId: {
      type: "string",
    },
    done: {
      type: "boolean",
    },
  },
} as const;

/** One recurring daily task: a resource the learner works on every day. */
const dailyTaskSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "resourceId", "resourceTitle", "label", "area"],
  properties: {
    id: {
      type: "string",
    },
    resourceId: {
      type: "string",
    },
    resourceTitle: {
      type: "string",
    },
    label: {
      type: ["string", "null"],
    },
    area: {
      type: ["string", "null"],
      enum: [...learningAreaEnum, null],
    },
  },
} as const;

/** A deferred/carried-over item: a lineup item plus the date it becomes available again. */
const deferredItemSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "kind", "title", "to", "done", "deferredTo"],
  properties: {
    ...lineupItemSchema.properties,
    deferredTo: {
      type: "string",
      pattern: "^\\d{4}-\\d{2}-\\d{2}$",
    },
  },
} as const;

/**
 * One scheduled task. `target` is one object with every variant's fields optional rather than a
 * `oneOf`: Ajv's `removeAdditional` strips properties while trying each `oneOf` branch, which would
 * eat the fields of whichever variant comes later. The service (`mapScheduledTaskTarget`) checks the
 * discriminant and its required id, and drops a malformed task.
 */
const scheduledTaskSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "date", "target", "done"],
  properties: {
    id: {
      type: "string",
    },
    date: {
      type: "string",
      pattern: "^\\d{4}-\\d{2}-\\d{2}$",
    },
    label: {
      type: ["string", "null"],
    },
    target: {
      type: "object",
      additionalProperties: false,
      required: ["kind"],
      properties: {
        kind: {
          type: "string",
          enum: ["resource", "question-sheet", "answer-sheet"],
        },
        resourceId: {
          type: "string",
        },
        resourceTitle: {
          type: "string",
        },
        // A denormalized section snapshot, stored as-is.
        section: {
          type: ["object", "null"],
        },
        questionSheetId: {
          type: "string",
        },
        answerSheetId: {
          type: "string",
        },
        title: {
          type: ["string", "null"],
        },
        partId: {
          type: ["string", "null"],
        },
      },
    },
    done: {
      type: "boolean",
    },
  },
} as const;

const updateStartSettingsBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    favoriteResourceIds: {
      type: ["array", "null"],
      items: {
        type: "string",
      },
    },
    lineup: {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["date", "items", "exclusions"],
      properties: {
        date: {
          type: "string",
          pattern: "^\\d{4}-\\d{2}-\\d{2}$",
        },
        items: {
          type: "array",
          items: lineupItemSchema,
        },
        exclusions: {
          type: "object",
          additionalProperties: false,
          required: ["mediaTypes", "sessionTypes", "learningAreas"],
          properties: {
            mediaTypes: {
              type: "array",
              items: {
                type: "string",
              },
            },
            sessionTypes: {
              type: "array",
              items: {
                type: "string",
                enum: ["reading", "listening", "shadowing", "writing", "drills", "practice"],
              },
            },
            learningAreas: {
              type: "array",
              items: {
                type: "string",
                enum: learningAreaEnum,
              },
            },
            complexityMin: {
              type: ["number", "null"],
            },
            complexityMax: {
              type: ["number", "null"],
            },
          },
        },
      },
    },
    deferred: {
      type: ["array", "null"],
      items: deferredItemSchema,
    },
    dailyTasks: {
      type: ["array", "null"],
      items: dailyTaskSchema,
    },
    // Was missing, so Ajv's removeAdditional silently dropped every scheduled-task write.
    scheduledTasks: {
      type: ["array", "null"],
      items: scheduledTaskSchema,
    },
    dailyTaskDone: {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["date", "doneIds"],
      properties: {
        date: {
          type: "string",
          pattern: "^\\d{4}-\\d{2}-\\d{2}$",
        },
        doneIds: {
          type: "array",
          items: {
            type: "string",
          },
        },
      },
    },
  },
} as const;

/** Per-rate override: a non-negative number, or null to reset to the default. */
const xpRateValueSchema = {
  type: ["number", "null"],
  minimum: 0,
} as const;

const updateXpSettingsBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    rates: {
      type: ["object", "null"],
      additionalProperties: false,
      // Derived from the canonical key list: a hand-maintained copy once drifted and silently
      // dropped rates (AJV removeAdditional strips unknown keys instead of rejecting them).
      properties: Object.fromEntries(XP_RATE_KEYS.map(key => [key, xpRateValueSchema])),
    },
  },
} as const;

/** One hidden inbox row: its kind + id, plus the title snapshot the hidden list displays. */
const hiddenAttentionItemSchema = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "id", "title", "hiddenAt"],
  properties: {
    kind: {
      type: "string",
      enum: [...ATTENTION_KINDS],
    },
    id: {
      type: "string",
      minLength: 1,
    },
    title: {
      type: ["string", "null"],
    },
    hiddenAt: {
      type: "string",
    },
  },
} as const;

const updateAttentionSettingsBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    hiddenKinds: {
      type: ["array", "null"],
      items: {
        type: "string",
        enum: [...ATTENTION_KINDS],
      },
    },
    hiddenItems: {
      type: ["array", "null"],
      items: hiddenAttentionItemSchema,
    },
  },
} as const;

const updateDictionarySettingsBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    endpointUrl: {
      type: ["string", "null"],
    },
    provider: {
      type: ["string", "null"],
      enum: ["jisho", "jotoba", null],
    },
  },
} as const;

/**
 * Settings routes, mounted under `/api/settings`. Cloud OCR credentials are stored server-side; the
 * GET endpoint returns only a masked view (presence + a short hint), never the raw secrets.
 */
export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/settings/ocr", {
    schema: {
      tags: ["settings"],
    },
  }, async () => getOcrSettings());

  app.patch("/api/settings/ocr", {
    schema: {
      tags: ["settings"],
      body: updateOcrSettingsBody,
    },
  }, async (req) => {
    return updateOcrSettings(req.body as UpdateOcrSettingsInput);
  });

  app.get("/api/settings/bookmarks", {
    schema: {
      tags: ["settings"],
    },
  }, async () => getBookmarksSettings());

  app.patch("/api/settings/bookmarks", {
    schema: {
      tags: ["settings"],
      body: updateBookmarksSettingsBody,
    },
  }, async (req) => {
    return updateBookmarksSettings(req.body as UpdateBookmarksSettingsInput);
  });

  app.get("/api/settings/renshuu", {
    schema: {
      tags: ["settings"],
    },
  }, async () => getRenshuuSettings());

  app.patch("/api/settings/renshuu", {
    schema: {
      tags: ["settings"],
      body: updateRenshuuSettingsBody,
    },
  }, async (req) => {
    return updateRenshuuSettings(req.body as UpdateRenshuuSettingsInput);
  });

  app.get("/api/settings/profile", {
    schema: {
      tags: ["settings"],
    },
  }, async () => getLearnerProfile());

  app.patch("/api/settings/profile", {
    schema: {
      tags: ["settings"],
      body: updateLearnerProfileBody,
    },
  }, async (req) => {
    return updateLearnerProfile(req.body as UpdateLearnerProfileInput);
  });

  app.get("/api/settings/start", {
    schema: {
      tags: ["settings"],
    },
  }, async () => getStartSettings());

  app.patch("/api/settings/start", {
    schema: {
      tags: ["settings"],
      body: updateStartSettingsBody,
    },
  }, async (req) => {
    return updateStartSettings(req.body as UpdateStartSettingsInput);
  });

  app.get("/api/settings/attention", {
    schema: {
      tags: ["settings"],
    },
  }, async () => getAttentionSettings());

  app.patch("/api/settings/attention", {
    schema: {
      tags: ["settings"],
      body: updateAttentionSettingsBody,
    },
  }, async (req) => {
    return updateAttentionSettings(req.body as UpdateAttentionSettingsInput);
  });

  app.get("/api/settings/xp", {
    schema: {
      tags: ["settings"],
    },
  }, async () => getXpSettings());

  app.patch("/api/settings/xp", {
    schema: {
      tags: ["settings"],
      body: updateXpSettingsBody,
    },
  }, async (req) => {
    return updateXpSettings(req.body as UpdateXpSettingsInput);
  });

  app.get("/api/settings/media", {
    schema: {
      tags: ["settings"],
    },
  }, async () => mediaStatus());

  app.post("/api/settings/media/test", {
    schema: {
      tags: ["settings"],
    },
  }, async () => testMediaConnection());

  app.get("/api/settings/dictionary", {
    schema: {
      tags: ["settings"],
    },
  }, async () => getDictionarySettings());

  app.patch("/api/settings/dictionary", {
    schema: {
      tags: ["settings"],
      body: updateDictionarySettingsBody,
    },
  }, async (req) => {
    return updateDictionarySettings(req.body as UpdateDictionarySettingsInput);
  });
}
