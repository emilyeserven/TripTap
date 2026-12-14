import type {
  AiLessonImportInput,
  CultureTopicsUpdate,
  GrammarTermsUpdate,
  VocabRenshuuUpdate,
} from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { aiLessonImportJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { aiLessonDocs } from "@/routes/schemas/ai-lesson-docs";
import { describeProps } from "@/routes/schemas/docs";
import { idParams } from "@/routes/schemas/params";
import { termsSchema } from "@/routes/schemas/terms";
import {
  AiLessonSlugConflictError,
  createAiLessonFromImport,
  deleteAiLesson,
  getAiLessonBySlug,
  getAiLessonContent,
  listAiLessons,
  updateAiLessonGrammarTerms,
  updateCultureTopics,
  updateSourceSentenceTerms,
  updateVocabRenshuu,
} from "@/services/ai-lessons";

const slugParams = {
  type: "object",
  required: ["slug"],
  properties: {
    slug: {
      type: "string",
      minLength: 1,
      description: "The AI lesson's slug (from the list), not its id.",
    },
  },
} as const;

const vocabRenshuuBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    renshuuAdded: {
      type: "boolean",
      description: "Whether the word has been added to a Renshuu list.",
    },
    renshuuList: {
      type: ["string", "null"],
      description: "Which Renshuu list, or null.",
    },
    starred: {
      type: "boolean",
      description: "Starred for practice.",
    },
  },
} as const;

const grammarTermsBody = {
  type: "object",
  additionalProperties: false,
  required: ["grammarTerms"],
  properties: {
    grammarTerms: {
      ...termsSchema,
      description:
        "The complete new list of Grammar-channel tags (replaces the old one), or null to clear.",
    },
  },
} as const;

const cultureTopicsBody = {
  type: "object",
  additionalProperties: false,
  required: ["topicIds"],
  properties: {
    topicIds: {
      type: ["array", "null"],
      description:
        "The complete new list of culture-topic ids (GET /api/culture-topics), or null to clear.",
      items: {
        type: "string",
        format: "uuid",
      },
    },
  },
} as const;

const importBody = describeProps(
  aiLessonImportJsonSchema as { properties: Record<string, unknown> },
  {
    slug: "URL-safe unique key: lowercase letters, numbers and hyphens. Must not already exist (409).",
    title: "Lesson title.",
    eyebrow: "Small heading above the title.",
    subtitle: "Subtitle.",
    scrollText: "Marquee text.",
    footerText: "Footer text.",
    targetLevel: "Target level, e.g. `N4`.",
    sourceUrl: "The page the lesson was built from, or null.",
    videoUrl: "An accompanying video, or null.",
    sourceLabel: "Label for the Source tab (default `Source`), or null.",
    categories: "Vocab categories: `{ key, jp, en, icon }`.",
    vocab: "Vocab cards: `{ jp, yomi, en, easyJp?, lvl, cat }`; `cat` must match a category `key`.",
    grammar: "Grammar patterns: `{ pat, gloss, note, ex: {jp,en}[], easyEx? }`.",
    source:
      "Source sentences: `{ jp, en, where, url?, easyJp?, grammar: {p,d}[], vocab: {w,y,m,lvl}[] }`.",
    culture:
      "Culture cards: `{ icon, jp, en, body, summaryEasy?, summaryFull?, terms: string[] }`.",
    sections: "Extra Markdown tabs: `{ title, body }`. Optional.",
  },
);

/** AI Lesson import + viewing routes, mounted under `/api/ai-lessons`. */
export async function aiLessonRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/ai-lessons",
    {
      schema: {
        tags: ["ai-lessons"],
        summary: "List AI lessons (summaries)",
      },
      config: aiLessonDocs.list,
    },
    async () => listAiLessons(),
  );

  // All AI Lesson content flattened across AI Lessons (for the global Culture/Vocab/Grammar/Sentences pages).
  app.get(
    "/api/ai-lesson-content",
    {
      schema: {
        tags: ["ai-lessons"],
        summary: "All AI-lesson content, flattened",
        description:
          "Every vocab item, culture card, grammar pattern and source sentence across all AI lessons, each naming its lesson. Feeds the cross-lesson Vocab, Culture, Grammar and Sentences views.",
      },
      config: aiLessonDocs.content,
    },
    async () => getAiLessonContent(),
  );

  app.get(
    "/api/ai-lessons/:slug",
    {
      schema: {
        tags: ["ai-lessons"],
        summary: "One AI lesson, with all its content",
        description: "Looked up by slug, not id.",
        params: slugParams,
      },
      config: aiLessonDocs.get,
    },
    async (req, reply) => {
      const { slug } = req.params as { slug: string };
      const lesson = await getAiLessonBySlug(slug);
      if (!lesson) return notFound(reply, "AI Lesson");
      return lesson;
    },
  );

  app.post(
    "/api/ai-lessons/import",
    {
      schema: {
        tags: ["ai-lessons"],
        summary: "Import an AI lesson from JSON",
        description:
          "The paste-JSON import (the `sentence-bank-lesson` format). The slug must be new.",
        body: importBody,
      },
      config: aiLessonDocs.import,
    },
    async (req, reply) => {
      try {
        const detail = await createAiLessonFromImport(req.body as AiLessonImportInput);
        return reply.code(201).send(detail);
      } catch (err) {
        if (err instanceof AiLessonSlugConflictError) {
          return reply.code(409).send({
            message: err.message,
          });
        }
        throw err;
      }
    },
  );

  // Update a vocab item's Renshuu annotation.
  app.patch(
    "/api/ai-lesson-vocab/:id",
    {
      schema: {
        tags: ["ai-lessons"],
        summary: "Update an AI-lesson vocab item's Renshuu note or star",
        params: idParams,
        body: vocabRenshuuBody,
      },
      config: aiLessonDocs.vocab,
    },
    async (req, reply) => {
      const updated = await updateVocabRenshuu(idOf(req), req.body as VocabRenshuuUpdate);
      if (!updated) return notFound(reply, "Vocab item");
      return updated;
    },
  );

  // Set the Grammar source tags on a grammar item.
  app.patch(
    "/api/ai-lesson-grammar/:id",
    {
      schema: {
        tags: ["ai-lessons"],
        summary: "Set the Grammar tags on an AI-lesson grammar pattern",
        params: idParams,
        body: grammarTermsBody,
      },
      config: aiLessonDocs.grammar,
    },
    async (req, reply) => {
      const { grammarTerms } = req.body as GrammarTermsUpdate;
      const updated = await updateAiLessonGrammarTerms(idOf(req), grammarTerms);
      if (!updated) return notFound(reply, "Grammar item");
      return updated;
    },
  );

  // Set the Grammar source tags on a source sentence.
  app.patch(
    "/api/ai-lesson-source-sentences/:id",
    {
      schema: {
        tags: ["ai-lessons"],
        summary: "Set the Grammar tags on an AI-lesson source sentence",
        params: idParams,
        body: grammarTermsBody,
      },
      config: aiLessonDocs.source,
    },
    async (req, reply) => {
      const { grammarTerms } = req.body as GrammarTermsUpdate;
      const updated = await updateSourceSentenceTerms(idOf(req), grammarTerms);
      if (!updated) return notFound(reply, "Source sentence");
      return updated;
    },
  );

  // Set the culture-topic tags on a culture card.
  app.patch(
    "/api/ai-lesson-culture/:id",
    {
      schema: {
        tags: ["ai-lessons"],
        summary: "Set the culture topics on an AI-lesson culture card",
        params: idParams,
        body: cultureTopicsBody,
      },
      config: aiLessonDocs.culture,
    },
    async (req, reply) => {
      const { topicIds } = req.body as CultureTopicsUpdate;
      const updated = await updateCultureTopics(idOf(req), topicIds);
      if (!updated) return notFound(reply, "Culture card");
      return updated;
    },
  );

  app.delete(
    "/api/ai-lessons/:id",
    {
      schema: {
        tags: ["ai-lessons"],
        summary: "Delete an AI lesson",
        description: "By id (not slug). Deletes all of its content.",
        params: idParams,
      },
      config: aiLessonDocs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteAiLesson(idOf(req));
      if (!deleted) return notFound(reply, "AI Lesson");
      return reply.code(204).send();
    },
  );
}
