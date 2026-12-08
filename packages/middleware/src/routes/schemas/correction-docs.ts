/**
 * Documentation for the Mistake Review routes: corrections, mistake patterns (`rule-tags`), contrast
 * sets (`rule-groups`) and phrase cards (`chunk-cards`). The described request bodies are the shared
 * JSON schemas from `@sentence-bank/types` with a description on each field (validation unchanged);
 * the response schemas mirror the wire types in `types/src/correction.ts`, `rule-tag.ts`,
 * `rule-group.ts` and `chunk-card.ts`. See `./docs.ts`.
 */

import type { DocResponsesConfig, Schema } from "@/routes/schemas/docs";

import {
  BATCH_CARD_CAP,
  createChunkCardJsonSchema,
  createCorrectionJsonSchema,
  createRuleGroupJsonSchema,
  DEFAULT_RECURRENCE_GATE,
  importCorrectionsJsonSchema,
  MAX_GROUP_PAIRS,
  MIN_GROUP_PAIRS,
  triageCorrectionJsonSchema,
} from "@sentence-bank/types";

import {
  arr,
  bool,
  crudDocs,
  describeProps,
  errorResponse,
  int,
  nullableStr,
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

/* ── Corrections ─────────────────────────────────────────────────────────────────────────────── */

const SOURCE = "Who corrected it: `tutor`, `native_speaker`, `app` or `self`. Defaults to `self`.";
const BUCKETS =
  "`slip` (knew it, fumbled), `rule_gap` (broke a rule you can name), `collocation` (natives phrase it " +
  "differently, or the rule can't be named) or `register` (wrong politeness level).";
const PATH =
  "The triage questions answered, in order (`q1`…`q4`). q1 knew it already? → slip; q2 ungrammatical? " +
  "yes → q3 (can you name the rule? → rule_gap, else collocation), no → q4 (wrong audience? → register, else " +
  "collocation).";

const importRef = obj("Where a correction was imported from.", {
  kind: str("`my_sentence`, `writing`, `answer_sheet`, `reading_session` or `practice_sentence`."),
  id: str("The source entity's id, or `<entityId>:<slotId>` for one answer-sheet slot."),
});

const triage = obj(
  "The triage verdict, or null while the correction is still in To triage.",
  {
    bucket: str(BUCKETS),
    path: strings(PATH),
    ruleTagKey: nullableStr("The mistake pattern's key (rule_gap only), else null."),
    scene: nullableStr("The scene or audience that was wrong (register only), else null."),
    triagedAt: str("When it was triaged (ISO timestamp)."),
    producedCardIds: strings("Ids of the phrase cards and contrast sets this correction produced."),
  },
  true,
);

export const createCorrectionBody = describeProps(createCorrectionJsonSchema, {
  original: "What the learner wrote. Required.",
  corrected: "The fix. Omit or null for a sentence added without one.",
  context: "The prompt or surrounding sentence, for context.",
  correctorNote: "The corrector's explanation.",
  source: SOURCE,
  lessonId: "The tutor lesson it came out of (UUID).",
  importedFrom:
    "Provenance when pulled from an existing entity: `{ kind, id }`. Normally set by POST " +
    "/api/corrections/import, not by hand.",
  batchId:
    "The capture session (UUID). Omit to start a new batch. Phrase cards are capped per batch.",
  triage:
    "A stored verdict. To triage a correction use POST /api/corrections/{id}/triage instead, which " +
    "validates the verdict and creates the mistake pattern.",
});

const correction = obj(
  "A correction: an (original, corrected) pair waiting for, or past, triage.",
  {
    id: str("Correction id (UUID)."),
    original: str("What the learner wrote."),
    corrected: nullableStr("The fix, or null for a sentence added without one."),
    context: nullableStr("The prompt or surrounding sentence, or null."),
    correctorNote: nullableStr("The corrector's explanation, or null."),
    source: str(SOURCE),
    lessonId: nullableStr("The tutor lesson it came out of, or null."),
    importedFrom: nullable(importRef),
    batchId: str("The capture session (UUID)."),
    triage,
    createdAt: str("Captured (ISO timestamp). Corrections have no updatedAt."),
  },
);

const correctionCrud = crudDocs("Correction", correction);

export const listCorrectionsDocs = {
  docResponses: {
    200: arr("Corrections, newest first.", correction),
    400: validationError,
  },
} satisfies DocResponsesConfig;

export const getCorrectionDocs = correctionCrud.get;
export const createCorrectionDocs = correctionCrud.create;
export const updateCorrectionDocs = correctionCrud.update;
export const deleteCorrectionDocs = correctionCrud.remove;

const logEntry = obj("One correction in the log.", {
  correctionId: str("The correction's id."),
  original: str("What the learner wrote."),
  corrected: nullableStr("The fix, or null."),
  batchId: str("Its capture batch (needed to file a phrase card under the batch cap)."),
  createdAt: str("Captured (ISO timestamp)."),
});

export const correctionLogDocs = {
  docResponses: {
    200: obj(
      "The mistake log, derived on read from triaged corrections (slips are deleted, so never appear).",
      {
        gate: int(
          `Strikes a mistake pattern needs before it earns a contrast set (currently ${DEFAULT_RECURRENCE_GATE}).`,
        ),
        ruleGaps: arr(
          "Rule gaps grouped by mistake pattern, most frequent first.",
          obj("One mistake pattern.", {
            ruleTagKey: str("The pattern's key."),
            ruleTagLabel: nullableStr("Its label, or null if not named yet."),
            grammarTagId: nullableStr("Linked Grammar-channel tag id, or null."),
            grammarTagName: nullableStr("That tag's name, or null."),
            occurrenceCount: int("How many corrections carry this pattern."),
            lastSeenAt: str("Most recent one (ISO timestamp)."),
            meetsGate: bool(
              "True once occurrenceCount ≥ gate: POST /api/rule-groups will accept a contrast set for it.",
            ),
            corrections: arr("Its corrections, newest first.", logEntry),
          }),
        ),
        collocations: arr("Collocation corrections, newest first.", logEntry),
        registers: arr("Register corrections, newest first.", logEntry),
      },
    ),
  },
} satisfies DocResponsesConfig;

export const grammarStatsDocs = {
  docResponses: {
    200: obj("How often a studied grammar point has been broken.", {
      grammarTagId: str("The Grammar-channel tag id asked about."),
      count: int("Rule-gap corrections whose mistake pattern links to it (0 when none)."),
      lastSeenAt: nullableStr("The most recent one (ISO timestamp), or null."),
    }),
    400: validationError,
  },
} satisfies DocResponsesConfig;

export const importableDocs = {
  docResponses: {
    200: arr(
      "Not-yet-imported pairs from that kind of entity.",
      obj("An importable pair.", {
        ref: importRef,
        original: str("What the learner wrote."),
        corrected: nullableStr("The fix, or null when the source has none."),
        correctorNote: nullableStr("The corrector's explanation, or null."),
        context: nullableStr("Surrounding prompt or sentence, or null."),
        label: nullableStr(
          "Where it came from, for display (a writing's date, a sheet's title), or null.",
        ),
        grammarTerms: arr(
          "Grammar-channel tags on the source entity.",
          obj("A bookmarks-app tag.", {
            id: str("Term id."),
            name: str("Term name."),
          }),
        ),
      }),
    ),
    400: validationError,
  },
} satisfies DocResponsesConfig;

export const importBody = describeProps(importCorrectionsJsonSchema, {
  refs:
    "The pairs to import, as the `ref`s GET /api/corrections/importable returned. Refs already imported, " +
    "or whose source is gone, are skipped silently.",
  batchId:
    "The capture session to file them under (UUID). Omit to start one batch for the whole import.",
});

export const importDocs = {
  docResponses: {
    201: arr(
      "The corrections created (skipped refs are absent, so this can be shorter than `refs`).",
      correction,
    ),
    400: validationError,
  },
} satisfies DocResponsesConfig;

export const triageBody = describeProps(triageCorrectionJsonSchema, {
  bucket: BUCKETS,
  path: PATH,
  ruleTagKey: "Required for `rule_gap`: the mistake pattern's key. Created if new.",
  scene: "Required for `register`: the scene or audience that was wrong.",
  ruleTagLabel: "For `rule_gap`: the pattern's label (also updates an existing pattern's label).",
  grammarTagId: "For `rule_gap`: link the pattern to a Grammar-channel tag.",
  grammarTagName: "That tag's name.",
});

export const triageDocs = {
  docResponses: {
    200: {
      ...correction,
      description: "Triaged. The correction with its verdict.",
    },
    204: {
      description: "A `slip`: the correction was deleted. No body.",
      type: "null",
    },
    400: errorResponse(
      "Validation failed, or `A rule gap must be tagged with a rule tag.` / `A register mistake must record the scene.`",
    ),
    404: errorResponse("`Correction not found`."),
  },
} satisfies DocResponsesConfig;

/* ── Mistake patterns (rule tags) ────────────────────────────────────────────────────────────── */

const ruleTag = obj(
  "A mistake pattern: a named, recurring grammar error that rule-gap corrections group under.",
  {
    key: str("Stable slug, e.g. `transitivity`. The join corrections use."),
    label: str("Display label."),
    grammarTagId: nullableStr("Linked Grammar-channel tag id, or null."),
    grammarTagName: nullableStr("That tag's name, or null."),
    createdAt: str("Created (ISO timestamp)."),
  },
);

export const listRuleTagsDocs = {
  docResponses: {
    200: arr("Every mistake pattern, by label.", ruleTag),
  },
} satisfies DocResponsesConfig;

export const getRuleTagDocs = {
  docResponses: {
    200: ruleTag,
    404: errorResponse("`Rule tag not found`."),
  },
} satisfies DocResponsesConfig;

export const upsertRuleTagDocs = {
  docResponses: {
    200: {
      ...ruleTag,
      description: "The pattern after the upsert.",
    },
    400: validationError,
  },
} satisfies DocResponsesConfig;

/* ── Contrast sets (rule groups) ─────────────────────────────────────────────────────────────── */

const side = obj("One side of a pair.", {
  jp: str("Japanese."),
  en: str("English gloss."),
});

const pair = obj("A minimal-contrast pair (one Anki note). Varies only the group's axis.", {
  id: str("Pair id (client-chosen)."),
  a: side,
  b: side,
  options: strings('Exactly two choices shown on the card front, e.g. ["消す", "消える"].'),
});

const GROUP_STATUS =
  "`proposed` (drafted, not exported), `active` (exported to Anki) or `suspended` (retired).";

export const createRuleGroupBody = describeProps(createRuleGroupJsonSchema, {
  ruleTagKey:
    "The mistake pattern it teaches. One contrast set per pattern, and the pattern needs " +
    `${DEFAULT_RECURRENCE_GATE} strikes first (see \`meetsGate\` in GET /api/corrections/log). Immutable.`,
  axis: "The single thing the pairs vary, e.g. `transitive vs intransitive`.",
  items: `${MIN_GROUP_PAIRS}–${MAX_GROUP_PAIRS} pairs: \`{ id, a: { jp, en }, b: { jp, en }, options: [two strings] }\`.`,
  seedCorrectionIds:
    "The corrections that earned it; each gets this set added to its producedCardIds.",
  status: `${GROUP_STATUS} Defaults to \`proposed\`.`,
});

const ruleGroup = obj(
  "A contrast set: 4–6 minimal pairs teaching one mistake pattern's boundary.",
  {
    id: str("Contrast set id (UUID)."),
    ruleTagKey: str("The mistake pattern it teaches (unique)."),
    axis: str("The single thing the pairs vary."),
    status: str(GROUP_STATUS),
    items: arr("The pairs.", pair),
    seedCorrectionIds: strings("The corrections that earned it."),
    createdAt: str("Created (ISO timestamp). Contrast sets have no updatedAt."),
    exportedAt: nullableStr("Last Anki export (ISO timestamp), or null."),
    suspendedAt: nullableStr("When suspended (ISO timestamp), or null."),
  },
);

const ruleGroupCrud = crudDocs("Rule group", ruleGroup);
export const ruleGroupDocs = {
  ...ruleGroupCrud,
  create: {
    docResponses: {
      ...ruleGroupCrud.create.docResponses,
      400: errorResponse(
        'Validation failed, the pattern hasn\'t hit the gate (`"<key>" has N strike(s); it needs 2 before it earns ' +
          "a group.`), or the pair count is outside 4–6.",
      ),
      409: errorResponse('`"<key>" already has a rule group.` Update that one instead.'),
    },
  },
  update: {
    docResponses: {
      ...ruleGroupCrud.update.docResponses,
      400: errorResponse("Validation failed, or the pair count is outside 4–6."),
    },
  },
} satisfies Record<string, DocResponsesConfig>;

/* ── Phrase cards (chunk cards) ──────────────────────────────────────────────────────────────── */

const FORMAT =
  "`situation_production` (an English scene → produce the Japanese) or `cloze` (blank the choice point).";

export const chunkCardFieldDescriptions = {
  correctionId:
    "The collocation correction it came from (UUID); that correction gets this card in producedCardIds.",
  batchId: `The correction's capture batch (UUID). At most ${BATCH_CARD_CAP} cards per batch. Immutable.`,
  chunk: "The phrase to memorize as one unit, e.g. お風呂に入る.",
  gloss: "English meaning. Required (may be empty).",
  format: FORMAT,
  prompt: "Card front: the English situation, or the sentence with a blank.",
  answer: "Card back: the chunk or the filled-in answer.",
  wrongForm: "The learner's incorrect form. Kept for the log only, never shown on a card.",
};

export const createChunkCardBody = describeProps(
  createChunkCardJsonSchema,
  chunkCardFieldDescriptions,
);

const chunkCard = obj("A phrase card mined from a collocation correction, for export to Anki.", {
  id: str("Phrase card id (UUID)."),
  correctionId: nullableStr("The correction it came from, or null if that was deleted."),
  batchId: str("Its capture batch."),
  chunk: str("The phrase."),
  gloss: str("English meaning."),
  format: str(FORMAT),
  prompt: str("Card front."),
  answer: str("Card back."),
  wrongForm: nullableStr("The learner's incorrect form (log only), or null."),
  createdAt: str("Created (ISO timestamp). Phrase cards have no updatedAt."),
  exportedAt: nullableStr("Last Anki export (ISO timestamp), or null."),
});

const chunkCardCrud = crudDocs("Chunk card", chunkCard);
export const chunkCardDocs = {
  ...chunkCardCrud,
  list: {
    docResponses: {
      200: arr("Phrase cards, newest first.", chunkCard),
      400: validationError,
    },
  },
  create: {
    docResponses: {
      ...chunkCardCrud.create.docResponses,
      400: errorResponse(
        `Validation failed, or the batch already has ${BATCH_CARD_CAP} cards (the volume cap). Retire one first.`,
      ),
    },
  },
} satisfies Record<string, DocResponsesConfig>;
