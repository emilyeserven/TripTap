import type { FastifyInstance } from "fastify";

import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify from "fastify";

import { activityRoutes } from "@/routes/activity";
import { aiLessonRoutes } from "@/routes/ai-lessons";
import { answerSheetRoutes } from "@/routes/answer-sheets";
import { bookmarkReadingRoutes } from "@/routes/bookmark-reading";
import { bookmarksRoutes } from "@/routes/bookmarks";
import { captureRoutes } from "@/routes/captures";
import { chunkCardsRoutes } from "@/routes/chunk-cards";
import { correctionsRoutes } from "@/routes/corrections";
import { cultureNoteRoutes } from "@/routes/culture-notes";
import { cultureTopicRoutes } from "@/routes/culture-topics";
import { dialoguesRoutes } from "@/routes/dialogues";
import { dictionaryRoutes } from "@/routes/dictionary";
import { discoveryRoutes } from "@/routes/discovery";
import { drillReasonCategoryRoutes } from "@/routes/drill-reason-categories";
import { drillSessionRoutes } from "@/routes/drill-sessions";
import { forwardedPrefix } from "@/routes/forwarded-prefix";
import { grammarAnalysisRoutes } from "@/routes/grammar-analysis";
import { grammarNoteRoutes } from "@/routes/grammar-notes";
import { grammarPointRoutes } from "@/routes/grammar-points";
import { handwritingRoutes } from "@/routes/handwriting";
import { healthRoutes } from "@/routes/health";
import { hermesRoutes } from "@/routes/hermes";
import { kanjiRoutes } from "@/routes/kanji";
import { lessonRoutes } from "@/routes/lessons";
import { listeningSessionsRoutes } from "@/routes/listening-sessions";
import { migakuImportRoutes } from "@/routes/migaku-import";
import { ocrRoutes } from "@/routes/ocr";
import { parseTemplateRoutes } from "@/routes/parse-templates";
import { questionSheetRoutes } from "@/routes/question-sheets";
import { readingSessionsRoutes } from "@/routes/reading-sessions";
import { renshuuRoutes } from "@/routes/renshuu";
import { ruleGroupsRoutes } from "@/routes/rule-groups";
import { ruleTagsRoutes } from "@/routes/rule-tags";
import { docResponsesTransform } from "@/routes/schemas/docs";
import { sentenceListRoutes } from "@/routes/sentence-lists";
import { sentenceRoutes } from "@/routes/sentences";
import { settingsRoutes } from "@/routes/settings";
import { shadowingSessionsRoutes } from "@/routes/shadowing-sessions";
import { sourceRoutes } from "@/routes/sources";
import { registerStudyCallLog, studyRoutes } from "@/routes/study";
import { studyFeedbackRoutes } from "@/routes/study-feedback";
import { tatoebaRoutes } from "@/routes/tatoeba";
import { termUsageRoutes } from "@/routes/term-usage";
import { themeRoutes } from "@/routes/themes";
import { theorySessionRoutes } from "@/routes/theory-sessions";
import { tutorRoutes } from "@/routes/tutors";
import { vocabRoutes } from "@/routes/vocab";
import { vocabQueueRoutes } from "@/routes/vocab-queue";
import { writingPromptRoutes } from "@/routes/writing-prompts";
import { writingRoutes } from "@/routes/writings";
import { xpRoutes } from "@/routes/xp";

/**
 * The top of `/docs` and the OpenAPI `info.description`. External LLM agents read the served spec, so
 * the ground rules they can't infer from the schemas live here; route-level rules sit in each route's
 * `description`.
 */
const API_DESCRIPTION = [
  "TripTap's API: a personal Japanese study workspace. The routes below are also used by external LLM agents.",
  "",
  "## For LLM agents",
  "",
  "- **Auth:** none. TripTap is only reachable on the learner's private network (Tailnet); send no token.",
  '- **Format:** JSON in and out (`Content-Type: application/json`). Errors are `{ "message": "…" }`.',
  "- **Where to start:** `GET /api/study/daily-options` for planning a study day (it carries ready-made `actions` for " +
    "the follow-up calls), `GET /api/bookmarks/{id}/reading` before recording reading progress, and " +
    "`GET /api/grammar/analyze-sentence` for grammar in a sentence, and `GET /api/discovery/i-plus-one` for example " +
    "sentences at the learner's level (then `POST /api/study/feedback` once they say how one felt).",
  "- **TripTap is the engine, you are the presenter.** It ranks, filters and detects; you explain and narrow. Do not " +
    "invent grammar points, readings, options or reasons that are not in a response.",
  "- **Read freely; write only when the learner did the thing or asked.** Every route's description says what it changes.",
  "- **Status codes:** 400 = the request is invalid (read the message and fix it; do not resend it unchanged). " +
    "404 = the id does not exist. 409 = the action no longer applies. 502 = an upstream service (e.g. the Bookmarks " +
    "app) failed or is unreachable; 503 = it is not configured or not ready yet. On 502/503, stop and tell the learner " +
    "rather than trying other routes.",
  "- **Unknown body fields are silently dropped**, not rejected: check the response to confirm a write did what you meant.",
  "- **Never write to the Bookmarks app directly**, and never use its `PATCH /api/bookmarks/{id}`: it replaces whole " +
    "property types and wipes data. Use TripTap's `/api/bookmarks/{id}/…` reading-state routes.",
].join("\n");

/** Build and configure the Fastify application (without starting it). */
export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? "info",
    },
  });

  await app.register(cors, {
    origin: true,
  });

  // Image uploads for OCR capture. Bypasses the default 1 MiB JSON body limit; cap the file size.
  await app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024,
    },
  });

  await app.register(swagger, {
    transform: docResponsesTransform,
    openapi: {
      info: {
        title: "sentence-bank API",
        version: "0.1.0",
        description: API_DESCRIPTION,
      },
      tags: [
        {
          name: "sentences",
          description: "Sentence bank endpoints",
        },
        {
          name: "practice-sentences",
          description: "Practice sentences (study-aid worksheet cards)",
        },
        {
          name: "my-sentences",
          description: "Learner-produced sentences awaiting correction",
        },
        {
          name: "writings",
          description: "Free-form learner writing with inline corrections",
        },
        {
          name: "question-sheets",
          description: "Reusable templates of textbook/worksheet questions",
        },
        {
          name: "answer-sheets",
          description: "Filled-in attempts at a question sheet, with corrections",
        },
        {
          name: "listening-sessions",
          description: "Listen and Shadow sessions — video + timestamped notes",
        },
        {
          name: "dialogues",
          description: "Multi-speaker scripts rendered as chat transcripts",
        },
        {
          name: "discovery",
          description:
            "i+1 sentence discovery: example sentences the learner can almost fully read, with what is new " +
            "in each (read-only: present its sentences, never add your own), and the learner's easy / i+1 / hard " +
            "ratings that tune it.",
        },
        {
          name: "grammar-analysis",
          description:
            "Deterministic grammar-pattern parser; returns only vetted grammar points. Read-only: explain its " +
            "output, never add to it.",
        },
        {
          name: "kanji",
          description: "Per-character view of the learner's corpus, derived on read",
        },
        {
          name: "migaku-import",
          description: "Import Migaku/Anki .apkg decks as sentences & vocab (with media)",
        },
        {
          name: "shadowing-sessions",
          description: "Shadowing practice sessions — looped video segments + notes",
        },
        {
          name: "reading-sessions",
          description: "Reading sessions — passage translation, corrections, word notes",
        },
        {
          name: "writing-prompts",
          description: "Reusable prompts to spark a free-write",
        },
        {
          name: "ai-lessons",
          description: "AI Lesson import & viewing",
        },
        {
          name: "lessons",
          description: "Tutoring lessons — date, tutor, listening/word notes, answer sheets",
        },
        {
          name: "tutors",
          description: "Tutors who run lessons",
        },
        {
          name: "culture-notes",
          description: "User-authored culture notes (bilingual, topic-tagged)",
        },
        {
          name: "culture-topics",
          description: "The flat app-internal topic taxonomy culture content is filed under",
        },
        {
          name: "themes",
          description:
            "TripTap's own theme tags (what an item is about), beside the bookmarks channels",
        },
        {
          name: "sentence-lists",
          description: "Named collections of shadowing-candidate sentences",
        },
        {
          name: "grammar-notes",
          description:
            "Rich notes on grammar usages, linking sentences, resources, and related grammar",
        },
        {
          name: "grammar-points",
          description:
            "The master grammar type — learner notes and AI-lesson patterns in one store, plus the condensing pass",
        },
        {
          name: "drill-sessions",
          description: "Drill Buddy — logged mistakes and reflections from drilling",
        },
        {
          name: "drill-reason-categories",
          description: "Drill Buddy — the reusable mistake-reason taxonomy",
        },
        {
          name: "theory-sessions",
          description: "Theory study sessions — pages/word-count study earning Grammar XP",
        },
        {
          name: "corrections",
          description: "Correction triage — capture, triage, and the derived error log",
        },
        {
          name: "rule-tags",
          description: "Correction triage — the global rule-error taxonomy",
        },
        {
          name: "rule-groups",
          description: "Correction triage — minimal-contrast-pair rule groups",
        },
        {
          name: "chunk-cards",
          description: "Correction triage — single-chunk collocation cards",
        },
        {
          name: "health",
          description: "Service health",
        },
        {
          name: "ocr",
          description: "Image text extraction (OCR)",
        },
        {
          name: "settings",
          description: "Server-side settings (e.g. cloud OCR credentials)",
        },
        {
          name: "captures",
          description: "OCR captures and their created items",
        },
        {
          name: "sources",
          description: "Source taxonomy (books, shows, articles)",
        },
        {
          name: "vocab",
          description: "Standalone vocabulary bank",
        },
        {
          name: "vocab-queue",
          description: "The Renshuu vocabulary queue: offer, mark added, eject/restore, blocklist",
        },
        {
          name: "parse-templates",
          description: "Saved capture-parsing templates",
        },
        {
          name: "bookmarks",
          description:
            "Proxy to the external Bookmarks app: tag/taxonomy lookups, and the reading-state routes " +
            "(`/api/bookmarks/{id}/reading`, `…/sections`, `…/progress/{property}`, `…/choices/{property}`) that are " +
            "the only safe way to record reading progress. Never write to the Bookmarks app directly.",
        },
        {
          name: "dictionary",
          description: "Japanese dictionary lookup proxy (Jisho / Jotoba)",
        },
        {
          name: "handwriting",
          description: "Handwriting character-recognition proxy for dictionary lookup",
        },
        {
          name: "tatoeba",
          description: "Tatoeba example-sentence lookup proxy",
        },
        {
          name: "renshuu",
          description: "Renshuu example-sentence lookup proxy",
        },
        {
          name: "hermes",
          description: "Run prompts through the learner's optional Hermes Agent gateway",
        },
        {
          name: "xp",
          description: "Experience points derived from learner activity, per learning area",
        },
        {
          name: "activity",
          description: "Daily activity feed derived from learner XP",
        },
        {
          name: "terms",
          description: "Cross-feature usage of a borrowed taxonomy term (tag)",
        },
        {
          name: "study",
          description:
            "LLM-facing daily study options, answers, and the call log. Start with GET /api/study/daily-options.",
        },
      ],
    },
  });
  await app.register(swaggerUi, {
    routePrefix: "/docs",
    // Under a sub-path deployment (BASE_URL) the gateway forwards the prefix it stripped; point
    // "Try it out" at `<prefix>/api` instead of the host root. At the root the document is unchanged.
    transformSpecification: (spec, req) => {
      const prefix = forwardedPrefix(req);
      return prefix
        ? {
            ...spec,
            servers: [
              {
                url: prefix,
              },
            ],
          }
        : spec;
    },
  });

  registerStudyCallLog(app);
  await app.register(healthRoutes);
  await app.register(bookmarksRoutes);
  await app.register(bookmarkReadingRoutes);
  await app.register(studyRoutes);
  await app.register(dictionaryRoutes);
  await app.register(handwritingRoutes);
  await app.register(tatoebaRoutes);
  await app.register(renshuuRoutes);
  await app.register(hermesRoutes);
  await app.register(sentenceRoutes);
  await app.register(writingRoutes);
  await app.register(questionSheetRoutes);
  await app.register(answerSheetRoutes);
  await app.register(listeningSessionsRoutes);
  await app.register(dialoguesRoutes);
  await app.register(shadowingSessionsRoutes);
  await app.register(sentenceListRoutes);
  await app.register(readingSessionsRoutes);
  await app.register(writingPromptRoutes);
  await app.register(tutorRoutes);
  await app.register(cultureNoteRoutes);
  await app.register(cultureTopicRoutes);
  await app.register(themeRoutes);
  await app.register(grammarNoteRoutes);
  await app.register(grammarPointRoutes);
  await app.register(grammarAnalysisRoutes);
  await app.register(discoveryRoutes);
  await app.register(studyFeedbackRoutes);
  await app.register(kanjiRoutes);
  await app.register(lessonRoutes);
  await app.register(drillReasonCategoryRoutes);
  await app.register(drillSessionRoutes);
  await app.register(theorySessionRoutes);
  await app.register(correctionsRoutes);
  await app.register(ruleTagsRoutes);
  await app.register(ruleGroupsRoutes);
  await app.register(chunkCardsRoutes);
  await app.register(sourceRoutes);
  await app.register(vocabRoutes);
  await app.register(vocabQueueRoutes);
  await app.register(captureRoutes);
  await app.register(parseTemplateRoutes);
  await app.register(aiLessonRoutes);
  await app.register(ocrRoutes);
  await app.register(migakuImportRoutes);
  await app.register(settingsRoutes);
  await app.register(xpRoutes);
  await app.register(activityRoutes);
  await app.register(termUsageRoutes);

  return app;
}
