import type { FastifyInstance } from "fastify";

import { idOf } from "@/routes/handlers";
import { arr, bool, int, nullableStr, obj, str } from "@/routes/schemas/docs";
import { getTermUsages } from "@/services/term-usage";

const termParams = {
  type: "object",
  required: ["id"],
  properties: {
    id: {
      type: "string",
      description:
        "A bookmarks-app term id (a tag's `id` from a `terms` / `grammarTerms` array), not a TripTap UUID.",
    },
  },
} as const;

const usageDocs = {
  docResponses: {
    200: obj("Everything tagged with the term, newest first within each kind.", {
      termId: str("The term asked about."),
      total: int("How many items, across all kinds."),
      usages: arr(
        "The tagged items.",
        obj("One tagged item.", {
          kind: str(
            "What it is: `sentence`, `my_sentence`, `practice_sentence`, `writing`, `question_sheet`, " +
              "`listening_session`, `shadowing_session`, `ai_lesson_grammar` or `ai_lesson_sentence`.",
          ),
          id: str("Its id (fetch it from its own route)."),
          title: str("Primary line: the sentence text, sheet title, session title…"),
          subtitle: nullableStr("Secondary line: a translation, gloss or date."),
          incorrect: bool(
            "True when the item records the term as used incorrectly (a My Sentence's `incorrectGrammarTerms`).",
          ),
        }),
      ),
    }),
  },
};

/**
 * Cross-feature term usage, mounted under `/api/terms`. One request answers "what have I done with
 * this tag?" across sentences, my sentences, practice, writings, question sheets and the
 * listening/shadowing sessions — previously only answerable by fetching every feature's list and
 * filtering in the browser.
 *
 * The id is a bookmarks-app term id (not a local uuid), so it is validated as a plain string.
 */
export async function termUsageRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/terms/:id/usages",
    {
      schema: {
        tags: ["terms"],
        summary: "Everything tagged with one bookmarks-app term",
        description:
          'Answers "what have I done with this tag?" across sentences, writings, exercises, sessions and AI lessons. An unknown id returns `total: 0`.',
        params: termParams,
      },
      config: usageDocs,
    },
    async req => {
      return getTermUsages(idOf(req));
    },
  );
}
