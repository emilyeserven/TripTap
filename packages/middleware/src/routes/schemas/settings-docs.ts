/**
 * Documentation for the settings routes, the bookmarks-app proxy, XP, activity and health. Response
 * schemas mirror `types/src/index.ts` (settings, bookmarks), `learner-profile.ts`, `start.ts`,
 * `attention.ts`, `xp.ts`, `dictionary.ts`, `activity.ts` and `migaku-import.ts` (media status).
 * See `./docs.ts`.
 */

import type { DocResponsesConfig, Schema } from "@/routes/schemas/docs";

import { XP_RATE_KEYS } from "@sentence-bank/types";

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

const nullable = (schema: Schema): Schema => ({
  ...schema,
  nullable: true,
});

/* ── Settings ────────────────────────────────────────────────────────────────────────────────── */

/** How every settings PATCH treats its fields. */
export const SETTINGS_PATCH =
  "Each field is optional: omit it to leave it unchanged, send null to clear it (back to the " +
  "env var or default). Returns the whole group after the change.";

const secret = (what: string) =>
  obj(`${what}: masked, never the raw value.`, {
    configured: bool("A value is stored."),
    hint: nullableStr("The last few characters, for recognition, or null."),
  });

/** One settings group's GET + PATCH documentation. */
function group(schema: Schema): { get: DocResponsesConfig; update: DocResponsesConfig } {
  return {
    get: {
      docResponses: {
        200: schema,
      },
    },
    update: {
      docResponses: {
        200: {
          ...schema,
          description: `Saved. ${String(schema.description)}`,
        },
        400: validationError,
      },
    },
  };
}

const bookmarksSource = nullable(
  obj("A tag channel's source, or null when unconfigured.", {
    kind: str("`tag` (its child tags are the choices) or `taxonomy` (its terms are the choices)."),
    id: str("The parent tag id or taxonomy id."),
    label: str("Its display name."),
    termId: nullableStr(
      "Taxonomy only: drill into this parent term (only its children are offered), or null.",
    ),
    termLabel: nullableStr("That term's name, or null."),
  }),
);

const tagMap = (keys: string) =>
  obj(
    `Maps each of ${keys} to a Resources-source tag \`{ id, name }\`; unmapped keys are absent.`,
    {},
  );

const lineupItemFields: Record<string, Schema> = {
  id: str("Item id."),
  kind: str("`due-sheet`, `area`, `starred-grammar`, `goal` or `custom`."),
  area: nullableStr("Learning area, or null."),
  title: str("Title."),
  description: nullableStr("Description, or null."),
  to: str("App route it links to."),
  params: obj("Route params (string values).", {}),
  search: obj("Route search params (string values).", {}),
  resourceId: str("The bookmark resource it was built from, if any."),
  sectionId: str("The section of that resource, if any."),
  done: bool("Checked off."),
};

export const settingsDocs = {
  ocr: group(
    obj("Cloud OCR keys (masked).", {
      ocrSpace: secret("OCR.space key"),
      googleVision: secret("Google Vision key"),
    }),
  ),
  bookmarks: group(
    obj("The bookmarks-app integration.", {
      endpointUrl: nullableStr("The bookmarks API base URL, or null for the env/default."),
      source: bookmarksSource,
      grammarSource: bookmarksSource,
      generalSource: bookmarksSource,
      resourceSource: bookmarksSource,
      learningAreaTags: tagMap("the learning areas (Speaking … Vocabulary)"),
      materialTypeTags: tagMap("`Graded`, `Native`, `Sequential Material`, `Out-of-Order OK`"),
      drillTags: tagMap("`Drills`"),
      theoryTags: tagMap("`Theory`"),
    }),
  ),
  renshuu: group(
    obj("The Renshuu API key (masked) and the study API's Renshuu settings.", {
      apiKey: secret("Renshuu key"),
      study: obj("What the study API reports from Renshuu.", {
        dailyVocabTarget: int("Vocab questions a day to aim for."),
        schedules: arr(
          "Reported schedules, in order; empty means every schedule that isn't frozen.",
          obj("One schedule.", {
            id: str("Renshuu schedule id."),
            label: str("Display name; empty uses Renshuu's name."),
          }),
        ),
        loadScheduleId: nullableStr("The schedule watched for the load signal, or null."),
      }),
    }),
  ),
  hermes: group(
    obj("The optional Hermes gateway (key masked).", {
      url: nullableStr("The Hermes API server's base URL, or null."),
      model: nullableStr("The `model` sent with each request, or null for `hermes-agent`."),
      apiKey: secret("Hermes API server key"),
      configured: bool("True when a URL and a key are both set."),
    }),
  ),
  profile: group(
    obj("The learner profile.", {
      goals: arr(
        "Up to 3 goals.",
        obj("A goal.", {
          id: str("Goal id."),
          title: str("Title."),
          notes: nullableStr("Detail, or null."),
          learningAreas: strings("Learning areas it targets."),
          grammarPointIds: strings("Grammar point ids it covers."),
          resources: arr(
            "Attached bookmark resources.",
            obj("One resource.", {
              resourceId: str("Bookmark id."),
              sectionIds: strings("Section ids; empty means the whole resource."),
            }),
          ),
        }),
      ),
      completedGoals: arr(
        "Finished goals, newest first, each with `completedAt`.",
        obj("A finished goal.", {
          id: str("Goal id."),
          title: str("Title."),
          completedAt: str("When it was archived (ISO timestamp)."),
        }),
      ),
      dailyXpGoal: {
        ...num("Daily XP target, or null when none."),
        nullable: true,
      },
      dayStartHour: int(
        "Local hour (0–23) a new day starts for XP; work before it counts for the day before. Default 0.",
      ),
    }),
  ),
  start: group(
    obj("The Today page's stored state.", {
      favoriteResourceIds: strings("Bookmark ids favorited locally (boosted in suggestions)."),
      lineup: nullable(
        obj("Today's plan, or null. May be stale: check `date`.", {
          date: str("The day it was built for (YYYY-MM-DD, local)."),
          items: arr("The planned items, in order.", obj("A plan item.", lineupItemFields)),
          exclusions: obj("What was excluded when building it.", {
            mediaTypes: strings("Excluded media types."),
            sessionTypes: strings("Excluded session types."),
            learningAreas: strings("Excluded learning areas."),
            complexityMin: {
              ...num("Minimum complexity, or null."),
              nullable: true,
            },
            complexityMax: {
              ...num("Maximum complexity, or null."),
              nullable: true,
            },
          }),
        }),
      ),
      deferred: arr(
        "Items deferred to a later day.",
        obj("A deferred item.", {
          ...lineupItemFields,
          deferredTo: str("The day it comes back (YYYY-MM-DD)."),
        }),
      ),
      dailyTasks: arr(
        "Recurring daily tasks.",
        obj("A daily task.", {
          id: str("Task id."),
          resourceId: str("The bookmark resource it points at."),
          resourceTitle: str("That resource's title (snapshot)."),
          label: nullableStr("Custom label, or null."),
          area: nullableStr("Learning area, or null."),
        }),
      ),
      dailyTaskDone: nullable(
        obj("Which daily tasks are checked off, or null. Check `date`.", {
          date: str("The day (YYYY-MM-DD)."),
          doneIds: strings("Checked-off daily task ids."),
        }),
      ),
      scheduledTasks: arr(
        "One-off tasks for a given day.",
        obj("A scheduled task.", {
          id: str("Task id."),
          date: str("The day (YYYY-MM-DD)."),
          label: nullableStr("Label, or null."),
          target: obj(
            'What it opens: `{ kind: "resource", resourceId, resourceTitle, section }` or ' +
              '`{ kind: "question-sheet", questionSheetId, … }`.',
            {},
          ),
          done: bool("Done."),
        }),
      ),
    }),
  ),
  attention: group(
    obj("What the Inbox hides.", {
      hiddenKinds: strings("Inbox kinds hidden entirely."),
      hiddenItems: arr(
        "Individually hidden rows.",
        obj("A hidden row.", {
          kind: str("Its inbox kind."),
          id: str("Its id (unique within the kind)."),
          title: nullableStr("Title when hidden, or null."),
          hiddenAt: str("When hidden (ISO timestamp)."),
        }),
      ),
    }),
  ),
  xp: group(
    obj("The effective XP rates (defaults merged with overrides).", {
      rates: obj(
        "XP per unit, by rate key.",
        Object.fromEntries(XP_RATE_KEYS.map(key => [key, num(`XP per unit for \`${key}\`.`)])),
      ),
    }),
  ),
  dictionary: group(
    obj("The dictionary lookup backend.", {
      endpointUrl: nullableStr("Dictionary API base URL, or null for the env/default."),
      provider: nullableStr("`jisho` or `jotoba`, or null for the env/default (`jisho`)."),
    }),
  ),
  media: {
    docResponses: {
      200: obj("Object storage (S3/Garage) configuration, without secrets.", {
        configured: bool("The essential S3 env vars are set."),
        endpoint: nullableStr("Endpoint URL, or null."),
        bucket: nullableStr("Bucket, or null."),
        region: nullableStr("Region label, or null."),
      }),
    },
  },
  mediaTest: {
    docResponses: {
      200: obj(
        "A live list/write/read/delete round-trip against the bucket. Always 200; check `ok`.",
        {
          ok: bool("Every check passed."),
          checks: obj("Each operation's result.", {
            list: bool("Listing worked."),
            write: bool("Writing a test object worked."),
            read: bool("Reading it back worked."),
            delete: bool("Deleting it worked."),
          }),
          error: nullableStr("Why it failed, or null."),
        },
      ),
    },
  },
};

/* ── Bookmarks proxy ─────────────────────────────────────────────────────────────────────────── */

const upstream = {
  502: errorResponse("The bookmarks app could not be reached or answered with an error."),
  503: errorResponse("The bookmarks app (or the channel's source) is not configured."),
};

const option = obj("A tag or taxonomy term.", {
  id: str("Its id in the bookmarks app."),
  name: str("Its name."),
  parentId: nullableStr("Parent tag/term id, or null."),
  slug: nullableStr("Slug, when the app sends one."),
  description: nullableStr("Description, when the app sends one."),
});

const options = (description: string) => ({
  docResponses: {
    200: arr(description, option),
    400: validationError,
    ...upstream,
  },
});

const sectionRef = obj("A section of a bookmark.", {
  id: str("Section id."),
  label: str("Breadcrumb label."),
  type: str("`name`, `url`, `page` or `timestamp`."),
  startValue: nullableStr("Start (page, timestamp…), or null."),
  endValue: nullableStr("End, or null."),
  name: str("The section's own name."),
  parentId: nullableStr("Parent section id, or null."),
  completed: bool("Marked completed in the bookmarks app."),
});

const sectionMatches = (description: string) => ({
  docResponses: {
    200: arr(
      description,
      obj("A bookmark section with its bookmark.", {
        bookmarkId: str("The bookmark's id."),
        bookmarkTitle: str("Its title."),
        bookmarkUrl: nullableStr("Its URL, or null."),
        imageUrl: nullableStr("Its thumbnail (a same-origin /api/bookmarks/… path), or null."),
        mediaType: nullableStr("Media type, e.g. `Video`, or null."),
        tagIds: strings("The bookmark's tag ids."),
        section: sectionRef,
      }),
    ),
    400: validationError,
    ...upstream,
  },
});

const resource = obj("A bookmark, widened for browsing.", {
  id: str("Bookmark id."),
  title: str("Title."),
  url: nullableStr("Primary link, or null."),
  website: nullable(
    obj("Its website.", {
      domain: str("Domain."),
      siteName: str("Site name."),
    }),
  ),
  runtimeSeconds: {
    ...int("Runtime in seconds, or null."),
    nullable: true,
  },
  mediaType: nullableStr("Media type, e.g. `Video`, or null."),
  complexity: nullable(
    obj("Complexity band.", {
      min: num("Lower bound."),
      max: num("Upper bound."),
    }),
  ),
  progress: nullable(
    obj("Progress.", {
      current: num("Done so far."),
      total: num("Total."),
      percent: num("Percent."),
      label: str("Display label."),
    }),
  ),
  favorite: bool("Favorited in the bookmarks app."),
  contentStatus: nullableStr("Content Status choice, e.g. `reading`, or null."),
  tagIds: strings("Tag ids."),
  imageUrl: nullableStr("Thumbnail (a same-origin /api/bookmarks/… path), or null."),
});

const record = (sectionsNote: string) =>
  obj("A bookmark.", {
    id: str("Bookmark id."),
    title: str("Title."),
    url: nullableStr("Primary link, or null."),
    mediaType: nullableStr("Media type, or null."),
    sections: arr(
      `Flattened timestamp sections ${sectionsNote}.`,
      obj("A timestamp section.", {
        id: str("Section id."),
        label: nullableStr("Label, or null."),
        startValue: str("Start."),
        endValue: str("End."),
      }),
    ),
    sectionTree: arr(
      `The full sections tree ${sectionsNote}.`,
      obj("A section node.", {
        id: str("Section id."),
        name: str("Name."),
        parentId: nullableStr("Parent id, or null."),
        type: str("`name`, `url`, `page` or `timestamp`."),
        startValue: nullableStr("Start, or null."),
        endValue: nullableStr("End, or null."),
        url: nullableStr("Link, or null."),
        tagIds: strings("Tag ids."),
        completed: bool("Completed."),
      }),
    ),
  });

const binary = (what: string) => ({
  docResponses: {
    200: {
      description: `The ${what} (binary), passed through from the bookmarks app.`,
    },
    404: errorResponse(`\`No ${what}\`.`),
    ...upstream,
  },
});

export const bookmarksDocs = {
  tags: options("Every tag in the bookmarks app."),
  taxonomies: {
    docResponses: {
      200: arr(
        "Every taxonomy.",
        obj("A taxonomy.", {
          id: str("Taxonomy id."),
          name: str("Name."),
          slug: str("Slug."),
          hierarchical: bool("Terms nest via parentId."),
          singleValue: bool("A bookmark may hold at most one of its terms."),
          icon: nullableStr("Icon, or null."),
          termCount: int("Number of terms."),
        }),
      ),
      ...upstream,
    },
  },
  terms: options("The taxonomy's terms."),
  vocabulary: options(
    "The channel's choices: the source tag's children, or the taxonomy's terms (under the drill-down " +
      "term when set). Empty when the channel has no source.",
  ),
  records: {
    docResponses: {
      200: arr(
        "Bookmarks in the channel's source, sorted by title.",
        record("(empty on this list)"),
      ),
      400: validationError,
      ...upstream,
    },
  },
  resources: {
    docResponses: {
      200: obj("The Library: bookmarks in the resource channel's source.", {
        resources: arr(
          "Bookmarks, sorted by title. Empty when no resource source is set.",
          resource,
        ),
        complexityScale: nullable(
          obj("The complexity scale, for the level filter.", {
            min: int("Lowest level."),
            max: int("Highest level."),
            labels: obj("Per-level labels keyed by level.", {}),
          }),
        ),
      }),
      ...upstream,
    },
  },
  byTag: {
    docResponses: {
      200: arr("Bookmarks carrying the tag, sorted by title.", resource),
      ...upstream,
    },
  },
  sections: sectionMatches("Every section of every bookmark, by bookmark title then label."),
  sectionsByTag: sectionMatches("Sections carrying the tag, across all bookmarks."),
  image: binary("image"),
  screenshot: binary("screenshot"),
  record: {
    docResponses: {
      200: record("(populated here)"),
      404: errorResponse("`Bookmark not found`."),
      ...upstream,
    },
  },
  createTerm: {
    docResponses: {
      200: {
        ...option,
        description: "Created in the bookmarks app. The new term, ready to pick.",
      },
      400: validationError,
      ...upstream,
    },
  },
} satisfies Record<string, DocResponsesConfig>;

/* ── XP, activity, health ────────────────────────────────────────────────────────────────────── */

const areaXp = obj("XP for one learning area.", {
  area: str("Learning area."),
  xp: num("XP."),
  byFeature: obj("XP per contributing feature (features with none are absent).", {}),
  goalBonusXp: num("Of `xp`, the goal-alignment bonus; absent when 0."),
});

const dayAreas = obj("Per-area XP for a day.", {
  totalXp: num("Total XP."),
  areas: arr("Per area.", areaXp),
});

const areaTotals = arr(
  "Per area.",
  obj("Area XP.", {
    area: str("Learning area."),
    xp: num("XP."),
  }),
);

export const xpDocs = {
  docResponses: {
    200: obj("XP derived on read from everything logged.", {
      totalXp: num("All-time XP."),
      goalBonusXp: num("Of that, the goal-alignment bonus; absent when 0."),
      areas: arr("All-time XP per area.", areaXp),
      recent: obj("The last `days` days.", {
        days: int("Window size."),
        totalXp: num("XP in the window."),
        areas: areaTotals,
      }),
      today: {
        ...dayAreas,
        description: "Today (local, from `tzOffsetMinutes` and the profile's dayStartHour).",
      },
      yesterday: {
        ...dayAreas,
        description: "Yesterday.",
      },
      dailyAreas: arr(
        "Per-area XP for each of the last 14 days, newest first.",
        obj("A day.", {
          date: str("YYYY-MM-DD."),
          areas: areaTotals,
        }),
      ),
      streak: nullable(
        obj("The daily-goal streak, or null with no daily XP goal.", {
          current: int("Current streak in days."),
          best: int("Best streak."),
          todayMet: bool("Today's goal is met."),
        }),
      ),
    }),
    400: validationError,
  },
} satisfies DocResponsesConfig;

export const activityDocs = {
  docResponses: {
    200: arr(
      "Days with XP, newest first (empty days are absent).",
      obj("A day.", {
        date: str("YYYY-MM-DD (local)."),
        totalXp: num("XP that day."),
        goalBonusXp: num("Of that, the goal bonus; absent when 0."),
        items: arr(
          "The work, highest XP first. Grants from one source in a day are merged.",
          obj("A piece of work.", {
            type: str("The XP feature, e.g. `reading`, `listening`."),
            id: nullableStr("The source row's id, or null."),
            title: nullableStr("A display title, or null."),
            xp: num("XP from it that day."),
            goalBonusXp: num("Of that, the goal bonus; absent when 0."),
            to: str("App route for it, when it has a page."),
            params: obj("Route params for `to`.", {}),
          }),
        ),
      }),
    ),
    400: validationError,
  },
} satisfies DocResponsesConfig;

export const healthDocs = {
  docResponses: {
    200: obj("The API is up.", {
      status: str("Always `ok`."),
    }),
  },
} satisfies DocResponsesConfig;
