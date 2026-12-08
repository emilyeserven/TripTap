/**
 * Documentation for the vocab queue, kanji, and lookup-proxy routes (dictionary, Renshuu/Tatoeba
 * examples, handwriting), plus the Migaku `.apkg` import. Response schemas mirror the wire types in
 * `types/src/vocab-queue.ts`, `kanji.ts`, `dictionary.ts`, `renshuu.ts`, `tatoeba.ts` and
 * `migaku-import.ts`. See `./docs.ts`.
 */

import type { DocResponsesConfig, Schema } from "@/routes/schemas/docs";

import {
  arr,
  bool,
  errorResponse,
  int,
  nullableStr,
  obj,
  str,
  validationError,
} from "@/routes/schemas/docs";
import { vocabSchema } from "@/routes/schemas/vocab-docs";

const strings = (description: string) =>
  arr(description, {
    type: "string",
  });

const furigana = (description: string): Schema => ({
  ...arr(
    description,
    obj("A token.", {
      t: str("Text run."),
      r: nullableStr("Its reading (kanji runs), or null."),
    }),
  ),
  nullable: true,
});

const invalidId = errorResponse("The id is not a UUID.");
const vocabNotFound = errorResponse("`Vocab not found`.");

/** The 502/503 pair every upstream proxy can return. */
function upstream(service: string, notConfigured: string | null): Record<number, Schema> {
  const responses: Record<number, Schema> = {
    502: errorResponse(`${service} could not be reached, or rejected the request.`),
  };
  if (notConfigured) responses[503] = errorResponse(notConfigured);
  return responses;
}

const storage = upstream(
  "Object storage",
  "Object storage (S3) is not configured on this deployment.",
);

/* ── Vocab ───────────────────────────────────────────────────────────────────────────────────── */

const updatedVocab = (description: string) => ({
  ...vocabSchema,
  description,
});

export const vocabDocs = {
  list: {
    docResponses: {
      200: arr("Every vocab item in every queue state, newest first.", vocabSchema),
    },
  },
  media: (which: string) => ({
    docResponses: {
      200: {
        description: `The ${which} file (binary).`,
      },
      400: invalidId,
      404: errorResponse(`\`No ${which} for this vocab item\` (also when the item doesn't exist).`),
      ...storage,
    },
  }),
  create: {
    docResponses: {
      201: updatedVocab("Created. The new vocab item (queued)."),
      400: validationError,
      409: errorResponse(
        '`"<term>" is on your vocabulary blocklist. Remove it from the blocklist to add it.`',
      ),
    },
  },
  bulk: {
    docResponses: {
      201: arr(
        "The items created. Blocklisted words are dropped silently, so this can be shorter than the input.",
        vocabSchema,
      ),
      400: validationError,
    },
  },
  sentences: {
    docResponses: {
      200: arr(
        "Sentences linked to the item, oldest first. Empty for an unknown id.",
        obj("A sentence, shaped like GET /api/sentences/{id}.", {}),
      ),
      400: invalidId,
    },
  },
  update: {
    docResponses: {
      200: updatedVocab("Updated. The whole vocab item."),
      400: validationError,
      404: vocabNotFound,
    },
  },
  remove: {
    docResponses: {
      204: {
        description: "Deleted, with its stored audio and image. No body.",
        type: "null",
      },
      400: invalidId,
      404: vocabNotFound,
    },
  },
} satisfies Record<string, DocResponsesConfig | ((which: string) => DocResponsesConfig)>;

/* ── Vocab queue ─────────────────────────────────────────────────────────────────────────────── */

const blocklistEntry = obj("A blocklisted word.", {
  id: str("Entry id (UUID)."),
  term: str("The word."),
  reading: str('The reading it blocks, or `""` to block the term under any reading.'),
  reason: nullableStr("Why it was blocked, or null."),
  createdAt: str("Blocked (ISO timestamp)."),
});

export const queueDocs = {
  offer: {
    docResponses: {
      200: obj("What was queued and what wasn't.", {
        created: arr("The words queued (new vocab items).", vocabSchema),
        skipped: arr(
          "The words not queued.",
          obj("A skipped word.", {
            term: str("The word (trimmed)."),
            reading: nullableStr("Its reading, or null."),
            reason: str(
              "`blocked` (on the blocklist) or `duplicate` (already a vocab item in any state, or " +
                "repeated in this request).",
            ),
          }),
        ),
      }),
      400: validationError,
    },
  },
  markAdded: {
    docResponses: {
      200: arr("The items now `added`. Unknown ids are ignored.", vocabSchema),
      400: validationError,
    },
  },
  renshuuCheck: {
    docResponses: {
      200: obj("The lookup results.", {
        checked: arr(
          "Items whose renshuuStatus was set (a `studying` word that was queued is also moved to " +
            "`added`). Unknown ids are ignored.",
          vocabSchema,
        ),
        unreadable: int(
          "Lookups whose response could not be read; those items are left unchanged, not marked " +
            "not_found.",
        ),
      }),
      400: validationError,
      ...upstream(
        "Renshuu",
        "No Renshuu API key is configured (Settings page or `RENSHUU_API_KEY`).",
      ),
    },
  },
  single: (what: string) => ({
    docResponses: {
      200: updatedVocab(what),
      400: validationError,
      404: vocabNotFound,
    },
  }),
  blocklist: {
    docResponses: {
      200: arr("Every blocklisted word, by term.", blocklistEntry),
    },
  },
  block: {
    docResponses: {
      201: arr("The whole blocklist after the change.", blocklistEntry),
      400: validationError,
    },
  },
  unblock: {
    docResponses: {
      204: {
        description: "Unblocked. No body.",
        type: "null",
      },
      400: invalidId,
      404: errorResponse("`Blocklist entry not found`."),
    },
  },
} satisfies Record<string, DocResponsesConfig | ((what: string) => DocResponsesConfig)>;

/* ── Kanji ───────────────────────────────────────────────────────────────────────────────────── */

const KANJI_STATUS =
  "The learner's mark: `new` (the default, never marked), `learning` or `known`.";
const KINDS = "`sentence`, `my-sentence`, `practice`, `vocab`, `dialogue` or `writing`";

const kanjiSummary = {
  char: str("The character; also its identifier in /api/kanji/{char}."),
  occurrences: int("Total appearances across the corpus (twice in one sentence counts twice)."),
  itemCount: int("Distinct items containing it."),
  kindCounts: obj(`Items containing it, per kind (${KINDS}).`, {}),
  firstSeenAt: str("Oldest item containing it (ISO timestamp)."),
  lastSeenAt: str("Newest item containing it (ISO timestamp)."),
  status: str(KANJI_STATUS),
};

const kanjiDetail = obj("One character with every item it appears in.", {
  ...kanjiSummary,
  note: nullableStr("The learner's note on it, or null."),
  items: arr(
    "Every item containing it, newest first.",
    obj("An item containing the character.", {
      kind: str(`Which kind of item: ${KINDS}.`),
      id: str("The item's id."),
      text: str("The item's text."),
      reading: furigana("Furigana for the text when the item stores it, else null."),
      gloss: nullableStr("A one-line gloss (translation, meaning or title), or null."),
      count: int("Times the character occurs in this item."),
      createdAt: str("When the item was created (ISO timestamp)."),
    }),
  ),
});

const kanjiNotFound = errorResponse(
  "`Kanji not found`: the character appears nowhere in the corpus.",
);

export const kanjiDocs = {
  list: {
    docResponses: {
      200: arr(
        "Every kanji in the corpus that passes the filters.",
        obj("A kanji grid row.", kanjiSummary),
      ),
      400: validationError,
    },
  },
  get: {
    docResponses: {
      200: kanjiDetail,
      400: validationError,
      404: kanjiNotFound,
    },
  },
  setStatus: {
    docResponses: {
      200: {
        ...kanjiDetail,
        description: "Saved. The character's detail with the new status and note.",
      },
      400: validationError,
      404: kanjiNotFound,
    },
  },
} satisfies Record<string, DocResponsesConfig>;

/* ── Lookups ─────────────────────────────────────────────────────────────────────────────────── */

export const dictionaryDocs = {
  docResponses: {
    200: arr(
      "Matching entries, in the provider's order. Empty when nothing matches.",
      obj("A dictionary entry.", {
        word: str("The headword (kanji form, or the reading for kana-only words)."),
        reading: str("Kana reading."),
        meanings: strings("English definitions from the primary sense(s)."),
        partsOfSpeech: strings("Parts of speech, e.g. `Noun`, `Suru verb`."),
        jlpt: nullableStr("JLPT level, e.g. `N5`, or null."),
        common: bool("Marked as a common word."),
      }),
    ),
    400: validationError,
    ...upstream("The dictionary", "No dictionary endpoint is configured."),
  },
} satisfies DocResponsesConfig;

const exampleFields = {
  text: str("The Japanese sentence."),
  reading: furigana("Furigana tokens, or null."),
  translation: nullableStr("English translation, or null."),
};

export const renshuuExampleDocs = {
  docResponses: {
    200: arr(
      "Example sentences, up to `limit`.",
      obj("A Renshuu example sentence.", {
        id: int("Renshuu's example-sentence id."),
        ...exampleFields,
        text: str(
          "The Japanese sentence, rewritten toward common kana spellings (Renshuu over-kanjifies, e.g. " +
            "此の → この).",
        ),
      }),
    ),
    400: validationError,
    ...upstream(
      "Renshuu",
      "No Renshuu API key is configured (Settings page or `RENSHUU_API_KEY`).",
    ),
  },
} satisfies DocResponsesConfig;

export const renshuuGrammarSearchDocs = {
  docResponses: {
    200: arr(
      "Grammar entries, up to `limit`, in Renshuu's order. Empty when nothing matched.",
      obj("A Renshuu grammar entry.", {
        id: str("Renshuu's grammar id: the value for a grammar point's `renshuuGrammarId`."),
        titleJapanese: nullableStr("Japanese title, e.g. さえ～ば."),
        titleEnglish: nullableStr("English title."),
        meaning: nullableStr("Short English meaning, when Renshuu gives one."),
        url: str("The entry's page on renshuu.org."),
      }),
    ),
    400: validationError,
    ...upstream(
      "Renshuu",
      "No Renshuu API key is configured (Settings page or `RENSHUU_API_KEY`).",
    ),
  },
} satisfies DocResponsesConfig;

export const tatoebaExampleDocs = {
  docResponses: {
    200: arr(
      "Example sentences, up to `limit`.",
      obj("A Tatoeba example sentence.", {
        id: int("Tatoeba's sentence id (for attribution)."),
        ...exampleFields,
        license: str("The sentence's license, e.g. `CC BY 2.0 FR`."),
        owner: nullableStr("The contributor's username, or null."),
      }),
    ),
    400: validationError,
    ...upstream("Tatoeba", null),
  },
} satisfies DocResponsesConfig;

export const handwritingDocs = {
  docResponses: {
    200: strings(
      "Candidate characters, best match first. Empty for empty ink or an unrecognized response.",
    ),
    400: validationError,
    ...upstream("The handwriting recognizer", null),
  },
} satisfies DocResponsesConfig;

/* ── Migaku import ───────────────────────────────────────────────────────────────────────────── */

const importFields = {
  id: str("Import id (UUID)."),
  filename: str("The uploaded file's name."),
  format: str(
    "`migaku` (Migaku's Sentence note type: each note becomes a focus vocab plus its example " +
      "sentence(s), linked) or `generic` (any other deck: one sentence or vocab row per note).",
  ),
  deckName: str("Deck name; every committed row is tagged `deck:<name>`."),
  status: str("`parsed` (awaiting review) or `committed`."),
  candidateCount: int("Cards extracted."),
  sentencesCreated: {
    ...int("Sentences created at commit, or null before."),
    nullable: true,
  },
  vocabCreated: {
    ...int("Vocab created at commit, or null before."),
    nullable: true,
  },
  skipped: {
    ...int("Duplicates skipped at commit, or null before."),
    nullable: true,
  },
  createdAt: str("Uploaded (ISO timestamp)."),
};

const importDetail = obj("A staged import with its candidates.", {
  ...importFields,
  candidates: arr(
    "The cards, for review.",
    obj("A card extracted from the deck.", {
      id: str("Candidate id within this import."),
      kind: str("Detected target: `sentence` or `vocab`."),
      text: str("Sentence text or vocab term, ruby markup stripped."),
      reading: arr(
        "Furigana parsed from `漢字[かな]` markup; empty when none.",
        obj("A token.", {
          t: str("Text run."),
          r: nullableStr("Its reading, or null."),
        }),
      ),
      meaning: nullableStr("Meaning or translation, or null."),
      notes: nullableStr("Focus-word explanation (vocab, Migaku format), or null."),
      tags: nullableStr("Comma-separated tags from the Anki note (always includes `migaku`)."),
      hasAudio: bool("Audio is in the package (preview via …/candidates/{candidateId}/audio)."),
      hasImage: bool("An image is in the package (preview via …/candidates/{candidateId}/image)."),
      alreadyExists: bool(
        "A matching sentence or vocab row already exists; skipped on commit unless " +
          "`dedupAction` says otherwise.",
      ),
    }),
  ),
  noteGroups: arr(
    "Vocab ↔ sentence groupings (Migaku format; empty for generic).",
    obj("A note group.", {
      id: str("Group id (the Anki note)."),
      vocabId: nullableStr("Candidate id of the focus vocab, or null."),
      sentenceIds: strings("Candidate ids of its example sentences."),
      hasImage: bool("The note has an image."),
    }),
  ),
});

const importNotFound = errorResponse("`Import not found`.");

export const migakuDocs = {
  list: {
    docResponses: {
      200: arr("Every import, newest first (without candidates).", obj("An import.", importFields)),
    },
  },
  upload: {
    docResponses: {
      201: {
        ...importDetail,
        description: "Parsed and staged. The import with its candidates.",
      },
      400: errorResponse("`Expected a .apkg file upload` (no file part)."),
      413: errorResponse("`The .apkg file is too large to import` (over 250 MiB)."),
      422: errorResponse("The file is not a readable `.apkg` (or has no notes / note types)."),
      ...storage,
    },
  },
  get: {
    docResponses: {
      200: importDetail,
      400: invalidId,
      404: importNotFound,
    },
  },
  media: (which: string) => ({
    docResponses: {
      200: {
        description: `The candidate's ${which} (binary), read from the staged package.`,
      },
      400: invalidId,
      404: errorResponse(
        `\`No ${which} for this candidate\` (also once the import is committed or discarded).`,
      ),
      ...storage,
    },
  }),
  commit: {
    docResponses: {
      200: obj("What the commit created.", {
        sentencesCreated: int("Sentences created."),
        vocabCreated: int("Vocab created."),
        linksCreated: int("Sentence ↔ vocab links written (Migaku format)."),
        skipped: int("Kept items skipped because a matching row already existed."),
      }),
      400: validationError,
      404: errorResponse(
        "`Import not found` (unknown or already committed), or `Staged import package is no " +
          "longer available`.",
      ),
      ...storage,
    },
  },
  reconcile: {
    docResponses: {
      200: obj("The sweep result.", {
        scanned: int("Objects listed under the media prefix."),
        live: int("Objects still referenced by a sentence, vocab item or staged import."),
        orphans: int("Unreferenced objects deleted (or that would be, in a dry run)."),
        dryRun: bool("True when nothing was deleted."),
      }),
      400: validationError,
      ...storage,
    },
  },
  discard: {
    docResponses: {
      204: {
        description: "Discarded. No body.",
        type: "null",
      },
      400: invalidId,
      404: importNotFound,
    },
  },
  deleteCards: {
    docResponses: {
      200: obj("What was deleted.", {
        sentencesDeleted: int("Sentences deleted."),
        vocabDeleted: int("Vocab items deleted."),
        legacySentencesKept: int(
          "Sentences tagged with this deck but not stamped with any import id (imported before ids were recorded, ambiguous). Left in place.",
        ),
        legacyVocabKept: int(
          "Vocab items tagged with this deck but not stamped with any import id. Left in place.",
        ),
      }),
      400: invalidId,
      404: importNotFound,
    },
  },
} satisfies Record<string, DocResponsesConfig | ((which: string) => DocResponsesConfig)>;
