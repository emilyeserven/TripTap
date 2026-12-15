import type {
  UpdateAttentionSettingsInput,
  UpdateBookmarksSettingsInput,
  UpdateDictionarySettingsInput,
  UpdateLearnerProfileInput,
  UpdateOcrSettingsInput,
  UpdateHermesSettingsInput,
  UpdateRenshuuSettingsInput,
  UpdateStartSettingsInput,
  UpdateXpSettingsInput,
} from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { ATTENTION_KINDS, XP_RATE_KEYS } from "@sentence-bank/types";

import { describeProps } from "@/routes/schemas/docs";
import { SETTINGS_PATCH, settingsDocs as docs } from "@/routes/schemas/settings-docs";
import { mediaStatus, testMediaConnection } from "@/services/media";
import {
  getAttentionSettings,
  getBookmarksSettings,
  getDictionarySettings,
  getLearnerProfile,
  getOcrSettings,
  getHermesSettings,
  getRenshuuSettings,
  getStartSettings,
  getXpSettings,
  updateAttentionSettings,
  updateBookmarksSettings,
  updateDictionarySettings,
  updateLearnerProfile,
  updateOcrSettings,
  updateHermesSettings,
  updateRenshuuSettings,
  updateStartSettings,
  updateXpSettings,
} from "@/services/settings";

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

const updateHermesSettingsBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    url: {
      type: ["string", "null"],
      maxLength: 2000,
      description:
        'The Hermes API server\'s base URL, e.g. `http://host:8642` or `http://host:8642/p/<profile>`. "" or null clears it.',
    },
    model: {
      type: ["string", "null"],
      maxLength: 200,
      description:
        'The `model` sent with each request (default `hermes-agent`). "" or null clears it.',
    },
    apiKey: {
      type: ["string", "null"],
      maxLength: 500,
      description:
        'The API server\'s `API_SERVER_KEY`. Overrides `HERMES_API_KEY`. "" or null clears it.',
    },
  },
} as const;

const updateRenshuuSettingsBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    apiKey: {
      type: ["string", "null"],
    },
    dailyVocabTarget: {
      type: "integer",
      minimum: 0,
      maximum: 10000,
    },
    schedules: {
      type: "array",
      maxItems: 50,
      items: {
        type: "object",
        required: ["id"],
        additionalProperties: false,
        properties: {
          id: {
            type: "string",
            minLength: 1,
            maxLength: 40,
          },
          label: {
            type: "string",
            maxLength: 100,
          },
        },
      },
    },
    loadScheduleId: {
      type: ["string", "null"],
      maxLength: 40,
    },
  },
} as const;

/** A bookmark resource attached to a goal, optionally narrowed to some sections. */
export const goalResourceSchema = {
  type: "object",
  additionalProperties: false,
  required: ["resourceId"],
  properties: {
    resourceId: {
      type: "string",
      minLength: 1,
      description: "Bookmark id in the bookmarks app.",
    },
    sectionIds: {
      type: "array",
      default: [],
      items: {
        type: "string",
      },
      description: "Section ids within it; empty means the whole resource.",
    },
  },
} as const;

const learnerGoalSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "title", "learningAreas", "grammarPointIds", "resources"],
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
    grammarPointIds: {
      type: "array",
      items: {
        type: "string",
      },
    },
    resources: {
      type: "array",
      items: goalResourceSchema,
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

/** What the learner excluded from today's suggestions (shared with `POST /api/study/plan`). */
export const lineupExclusionsSchema = {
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
        exclusions: lineupExclusionsSchema,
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

const ocrBody = describeProps(updateOcrSettingsBody, {
  ocrSpaceApiKey: "OCR.space API key. Overrides `OCR_SPACE_API_KEY`.",
  googleVisionApiKey: "Google Cloud Vision API key. Overrides `GOOGLE_VISION_API_KEY`.",
});

const SOURCE =
  "`{ kind: tag|taxonomy, id, label, termId?, termLabel? }`: a parent tag (its children are the choices) or " +
  "a taxonomy (its terms, or only `termId`'s children when set).";
const TAG_MAP = "replaced whole; each value is a Resources-source tag `{ id, name }`.";

const bookmarksBody = describeProps(updateBookmarksSettingsBody, {
  endpointUrl: "The bookmarks API base URL. Overrides `BOOKMARKS_API_URL`.",
  source: `Vocabulary channel source: ${SOURCE}`,
  grammarSource: `Grammar channel source: ${SOURCE}`,
  generalSource: `General channel source: ${SOURCE}`,
  resourceSource: `Textbooks & Worksheets (Library) channel source: ${SOURCE}`,
  learningAreaTags: `Learning area → tag map (Speaking … Vocabulary), ${TAG_MAP}`,
  materialTypeTags: `Material type → tag map (Graded, Native, Sequential Material, Out-of-Order OK), ${TAG_MAP}`,
  drillTags: `\`Drills\` → tag map, ${TAG_MAP}`,
  theoryTags: `\`Theory\` → tag map, ${TAG_MAP}`,
});

const renshuuBody = describeProps(updateRenshuuSettingsBody, {
  apiKey: "renshuu.org API key. Overrides `RENSHUU_API_KEY`.",
  dailyVocabTarget:
    "Vocab questions a day to aim for (default 100). Drives the `renshuu-vocab-target` study signal.",
  schedules:
    "Renshuu schedules the study API reports, `{ id, label? }`, in order; replaces the list. Empty means every schedule that isn't frozen.",
  loadScheduleId:
    'The schedule whose due count is watched for the `renshuu-load` signal. null or "" clears it.',
});

const profileBody = describeProps(updateLearnerProfileBody, {
  goals:
    "Up to 3 goals `{ id, title, notes?, learningAreas[], grammarPointIds[], resources[{ resourceId, sectionIds[] }] }`, first = main, replaced whole. " +
    "Goals boost matching suggestions and earn a goal-alignment XP bonus.",
  dailyXpGoal: "Daily XP target. 0 or null removes it (and the streak).",
  dayStartHour: "Local hour (0–23) a new day starts for XP and activity. 0 or null means midnight.",
});

const LINEUP_ITEM =
  "`{ id, kind: due-sheet|area|starred-grammar|goal|custom, area?, title, description?, to, params?, search?, " +
  "resourceId?, sectionId?, done }`";

const startBody = describeProps(updateStartSettingsBody, {
  favoriteResourceIds: "Bookmark ids to boost in suggestions, replaced whole.",
  lineup:
    `Today's plan \`{ date, items: ${LINEUP_ITEM}[], exclusions }\`, replaced whole. null clears it. Usually ` +
    "written by the Today page; an agent should add to it only on request.",
  deferred:
    "Items pushed to a later day: lineup items plus `deferredTo` (YYYY-MM-DD), replaced whole.",
  dailyTasks:
    "Recurring daily tasks `{ id, resourceId, resourceTitle, label, area }`, replaced whole.",
  dailyTaskDone: "Today's check-offs `{ date, doneIds }`.",
});

const attentionBody = describeProps(updateAttentionSettingsBody, {
  hiddenKinds: "Inbox kinds to hide entirely, replaced whole.",
  hiddenItems:
    "Individually hidden rows `{ kind, id, title, hiddenAt }`, replaced whole (duplicates dropped).",
});

const xpBody = describeProps(updateXpSettingsBody, {
  rates:
    "Per-key overrides: a number overrides, null resets that key, an omitted key is left alone. Sending the " +
    "default value also removes the override. `rates: null` resets every rate.",
});

const dictionaryBody = describeProps(updateDictionarySettingsBody, {
  endpointUrl: "Dictionary API base URL. Overrides the env var.",
  provider: "`jisho` or `jotoba`.",
});

/**
 * Settings routes, mounted under `/api/settings`. Cloud OCR credentials are stored server-side; the
 * GET endpoint returns only a masked view (presence + a short hint), never the raw secrets.
 */
export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/settings/ocr",
    {
      schema: {
        tags: ["settings"],
        summary: "Read the OCR settings",
        description: "Keys are masked: only whether one is set and its last characters.",
      },
      config: docs.ocr.get,
    },
    async () => getOcrSettings(),
  );

  app.patch(
    "/api/settings/ocr",
    {
      schema: {
        tags: ["settings"],
        summary: "Update the OCR settings",
        description: `Stored keys override the env vars. Send a key to set it, null to clear it. ${SETTINGS_PATCH}`,
        body: ocrBody,
      },
      config: docs.ocr.update,
    },
    async req => {
      return updateOcrSettings(req.body as UpdateOcrSettingsInput);
    },
  );

  app.get(
    "/api/settings/bookmarks",
    {
      schema: {
        tags: ["settings"],
        summary: "Read the bookmarks-app settings",
        description:
          "The endpoint and the source of each of the four tag channels, plus the Library tag maps.",
      },
      config: docs.bookmarks.get,
    },
    async () => getBookmarksSettings(),
  );

  app.patch(
    "/api/settings/bookmarks",
    {
      schema: {
        tags: ["settings"],
        summary: "Update the bookmarks-app settings",
        description: SETTINGS_PATCH,
        body: bookmarksBody,
      },
      config: docs.bookmarks.update,
    },
    async req => {
      return updateBookmarksSettings(req.body as UpdateBookmarksSettingsInput);
    },
  );

  app.get(
    "/api/settings/renshuu",
    {
      schema: {
        tags: ["settings"],
        summary: "Read the Renshuu settings",
        description: "The key is masked.",
      },
      config: docs.renshuu.get,
    },
    async () => getRenshuuSettings(),
  );

  app.patch(
    "/api/settings/renshuu",
    {
      schema: {
        tags: ["settings"],
        summary: "Update the Renshuu settings",
        description: `Send a key to set it, null to clear it. ${SETTINGS_PATCH}`,
        body: renshuuBody,
      },
      config: docs.renshuu.update,
    },
    async req => {
      return updateRenshuuSettings(req.body as UpdateRenshuuSettingsInput);
    },
  );

  app.get(
    "/api/settings/hermes",
    {
      schema: {
        tags: ["settings"],
        summary: "Read the Hermes gateway settings",
        description: "The key is masked. `configured` is true when a URL and a key are both set.",
      },
      config: docs.hermes.get,
    },
    async () => getHermesSettings(),
  );

  app.patch(
    "/api/settings/hermes",
    {
      schema: {
        tags: ["settings"],
        summary: "Update the Hermes gateway settings",
        description: `Send a value to set it, null or "" to clear it. ${SETTINGS_PATCH}`,
        body: updateHermesSettingsBody,
      },
      config: docs.hermes.update,
    },
    async req => {
      return updateHermesSettings(req.body as UpdateHermesSettingsInput);
    },
  );

  app.get(
    "/api/settings/profile",
    {
      schema: {
        tags: ["settings"],
        summary: "Read the learner profile settings",
        description: "Goals, daily XP goal and day-start hour.",
      },
      config: docs.profile.get,
    },
    async () => getLearnerProfile(),
  );

  app.patch(
    "/api/settings/profile",
    {
      schema: {
        tags: ["settings"],
        summary: "Update the learner profile settings",
        description: SETTINGS_PATCH,
        body: profileBody,
      },
      config: docs.profile.update,
    },
    async req => {
      return updateLearnerProfile(req.body as UpdateLearnerProfileInput);
    },
  );

  app.get(
    "/api/settings/start",
    {
      schema: {
        tags: ["settings"],
        summary: "Read the Today page settings",
        description:
          "The plan, deferred items, daily tasks and scheduled tasks. Dates are the client's local YYYY-MM-DD; a stale `lineup` or `dailyTaskDone` (other date) should be treated as empty.",
      },
      config: docs.start.get,
    },
    async () => getStartSettings(),
  );

  app.patch(
    "/api/settings/start",
    {
      schema: {
        tags: ["settings"],
        summary: "Update the Today page settings",
        description: `Array fields are replaced whole; an empty array or null clears them. ${SETTINGS_PATCH}`,
        body: startBody,
      },
      config: docs.start.update,
    },
    async req => {
      return updateStartSettings(req.body as UpdateStartSettingsInput);
    },
  );

  app.get(
    "/api/settings/attention",
    {
      schema: {
        tags: ["settings"],
        summary: "Read the Inbox settings",
        description: "Which Inbox kinds and rows are hidden.",
      },
      config: docs.attention.get,
    },
    async () => getAttentionSettings(),
  );

  app.patch(
    "/api/settings/attention",
    {
      schema: {
        tags: ["settings"],
        summary: "Update the Inbox settings",
        description: SETTINGS_PATCH,
        body: attentionBody,
      },
      config: docs.attention.update,
    },
    async req => {
      return updateAttentionSettings(req.body as UpdateAttentionSettingsInput);
    },
  );

  app.get(
    "/api/settings/xp",
    {
      schema: {
        tags: ["settings"],
        summary: "Read the XP rate settings",
        description: "The effective rate for every XP key.",
      },
      config: docs.xp.get,
    },
    async () => getXpSettings(),
  );

  app.patch(
    "/api/settings/xp",
    {
      schema: {
        tags: ["settings"],
        summary: "Update the XP rate settings",
        description: SETTINGS_PATCH,
        body: xpBody,
      },
      config: docs.xp.update,
    },
    async req => {
      return updateXpSettings(req.body as UpdateXpSettingsInput);
    },
  );

  app.get(
    "/api/settings/media",
    {
      schema: {
        tags: ["settings"],
        summary: "Object storage status",
        description: "Whether S3/Garage is configured (from env vars; no secrets). Read-only.",
      },
      config: docs.media,
    },
    async () => mediaStatus(),
  );

  app.post(
    "/api/settings/media/test",
    {
      schema: {
        tags: ["settings"],
        summary: "Test the object storage connection",
        description:
          "Writes, reads, lists and deletes a test object. Always 200: check `ok` and `error`.",
      },
      config: docs.mediaTest,
    },
    async () => testMediaConnection(),
  );

  app.get(
    "/api/settings/dictionary",
    {
      schema: {
        tags: ["settings"],
        summary: "Read the dictionary settings",
      },
      config: docs.dictionary.get,
    },
    async () => getDictionarySettings(),
  );

  app.patch(
    "/api/settings/dictionary",
    {
      schema: {
        tags: ["settings"],
        summary: "Update the dictionary settings",
        description: SETTINGS_PATCH,
        body: dictionaryBody,
      },
      config: docs.dictionary.update,
    },
    async req => {
      return updateDictionarySettings(req.body as UpdateDictionarySettingsInput);
    },
  );
}
