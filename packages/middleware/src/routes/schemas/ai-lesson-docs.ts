/**
 * Documentation-only response schemas for the AI lesson routes (`routes/ai-lessons.ts`), mirroring
 * the persisted types in `types/src/ai-lesson.ts`. See `./docs.ts`.
 */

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

const strings = (description: string) =>
  arr(description, {
    type: "string",
  });

const persisted = {
  id: str("Item id (UUID)."),
  sortOrder: int("Position within the lesson."),
};

const lessonRef = {
  aiLessonSlug: str("Slug of the AI lesson it belongs to."),
  aiLessonTitle: str("Title of that AI lesson."),
};

const termRefs = (description: string) => ({
  ...arr(
    description,
    obj("A bookmarks-app tag.", {
      id: str("Term id."),
      name: str("Term name."),
      kind: str("`tag` or `taxonomy`."),
      sourceId: str("The source tag/taxonomy."),
      sourceLabel: str("That source's name."),
      category: str("Tag channel: vocabulary, grammar, general or resource."),
    }),
  ),
  nullable: true,
});

const example = obj("An example sentence.", {
  jp: str("Japanese."),
  en: str("English."),
});

const vocabItem = {
  ...persisted,
  jp: str("The word (kanji/kana)."),
  yomi: str("Reading, e.g. やど."),
  en: str("English gloss."),
  easyJp: nullableStr("Plain-Japanese (N4) definition, or null."),
  lvl: str("Level tag: N1–N5 or a freeform tag."),
  cat: str("Category key (matches a `categories[].key`)."),
  renshuuAdded: bool("Whether it has been added to a Renshuu list."),
  renshuuList: nullableStr("Which Renshuu list, or null."),
  starred: bool("Starred for practice."),
};

const grammarItem = {
  ...persisted,
  pat: str("The pattern, e.g. 〜たいんですが."),
  gloss: str("Short gloss."),
  note: str("Explanation."),
  ex: arr("Examples.", example),
  easyEx: {
    ...arr("Simpler examples, or null.", example),
    nullable: true,
  },
  grammarTerms: termRefs("Grammar-channel tags set in the app, or null."),
};

const sourceItem = {
  ...persisted,
  jp: str("The sentence."),
  en: str("Translation."),
  where: str("Where it came from."),
  url: nullableStr("Deep link to the source."),
  easyJp: nullableStr("Simplified restatement."),
  grammar: arr(
    "Grammar points in it.",
    obj("A point.", {
      p: str("Pattern."),
      d: str("Description."),
    }),
  ),
  vocab: arr(
    "Vocabulary in it.",
    obj("A word.", {
      w: str("Word."),
      y: str("Reading."),
      m: str("Meaning."),
      lvl: str("Level tag."),
    }),
  ),
  grammarTerms: termRefs("Grammar-channel tags set in the app, or null."),
};

const cultureItem = {
  ...persisted,
  icon: str("Icon key."),
  jp: str("Japanese heading."),
  en: str("English heading."),
  body: str("Body paragraph."),
  summaryEasy: nullableStr("Simplified-Japanese summary."),
  summaryFull: nullableStr("Native-level Japanese summary."),
  terms: strings("Vocab terms surfaced as hover chips."),
  topicIds: {
    ...strings("Culture-topic ids set in the app, or null."),
    nullable: true,
  },
};

const meta = {
  id: str("AI lesson id (UUID): use it to delete."),
  slug: str("URL-safe unique key: use it to fetch."),
  title: str("Title."),
  eyebrow: str("Small heading above the title."),
  subtitle: str("Subtitle."),
  scrollText: str("Marquee text."),
  footerText: str("Footer text."),
  targetLevel: str("Target level, e.g. `N4`."),
  sourceUrl: nullableStr("The source page it was built from."),
  videoUrl: nullableStr("An accompanying video."),
  sourceLabel: nullableStr("Label for the Source tab."),
  createdAt: str("Imported (ISO)."),
};

const detail = obj("A full AI lesson with all its content.", {
  ...meta,
  categories: arr(
    "Vocab categories.",
    obj("A category.", {
      ...persisted,
      key: str("Key referenced by `vocab[].cat`."),
      jp: str("Japanese label."),
      en: str("English label."),
      icon: str("Icon key."),
    }),
  ),
  vocab: arr("Vocabulary cards.", obj("A vocab item.", vocabItem)),
  grammar: arr("Grammar patterns.", obj("A grammar item.", grammarItem)),
  source: arr("Source sentences with breakdowns.", obj("A source sentence.", sourceItem)),
  culture: arr("Culture cards.", obj("A culture card.", cultureItem)),
  sections: arr(
    "Extra Markdown tabs.",
    obj("A tab.", {
      title: str("Tab label."),
      body: str("Markdown body."),
    }),
  ),
});

const notFound = (noun: string) => errorResponse(`\`${noun} not found\`.`);

export const aiLessonDocs = {
  list: {
    docResponses: {
      200: arr(
        "Every AI lesson, summarized.",
        obj("An AI lesson summary.", {
          id: str("AI lesson id."),
          slug: str("Slug: GET /api/ai-lessons/{slug} for the full lesson."),
          title: str("Title."),
          subtitle: str("Subtitle."),
          targetLevel: str("Target level."),
          createdAt: str("Imported (ISO)."),
          counts: obj("How many items of each kind.", {
            categories: int("Categories."),
            vocab: int("Vocab items."),
            grammar: int("Grammar patterns."),
            source: int("Source sentences."),
            culture: int("Culture cards."),
          }),
        }),
      ),
    },
  },
  content: {
    docResponses: {
      200: obj("Every AI lesson's content, flattened. Each item also names its lesson.", {
        vocab: arr(
          "All vocab items.",
          obj("A vocab item.", {
            ...vocabItem,
            ...lessonRef,
          }),
        ),
        culture: arr(
          "All culture cards.",
          obj("A culture card.", {
            ...cultureItem,
            ...lessonRef,
          }),
        ),
        grammar: arr(
          "All grammar patterns.",
          obj("A grammar item.", {
            ...grammarItem,
            ...lessonRef,
          }),
        ),
        sentences: arr(
          "All source sentences.",
          obj("A source sentence.", {
            ...sourceItem,
            ...lessonRef,
          }),
        ),
      }),
    },
  },
  get: {
    docResponses: {
      200: detail,
      404: notFound("AI Lesson"),
    },
  },
  import: {
    docResponses: {
      201: {
        ...detail,
        description: "Imported. The full lesson.",
      },
      400: validationError,
      409: errorResponse('`An AI Lesson with slug "…" already exists`. Pick another slug.'),
    },
  },
  vocab: {
    docResponses: {
      200: obj("The updated vocab item.", vocabItem),
      400: validationError,
      404: notFound("Vocab item"),
    },
  },
  grammar: {
    docResponses: {
      200: obj("The updated grammar item.", grammarItem),
      400: validationError,
      404: notFound("Grammar item"),
    },
  },
  source: {
    docResponses: {
      200: obj("The updated source sentence.", sourceItem),
      400: validationError,
      404: notFound("Source sentence"),
    },
  },
  culture: {
    docResponses: {
      200: obj("The updated culture card.", cultureItem),
      400: validationError,
      404: notFound("Culture card"),
    },
  },
  remove: {
    docResponses: {
      204: {
        description: "Deleted, with all its content. No body.",
        type: "null",
      },
      400: errorResponse("The id is not a UUID."),
      404: notFound("AI Lesson"),
    },
  },
};
