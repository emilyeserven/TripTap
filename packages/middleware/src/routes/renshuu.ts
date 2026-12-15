import type { FastifyInstance } from "fastify";

import { exampleSearchRoute } from "@/routes/example-search";
import { renshuuExampleDocs, renshuuGrammarSearchDocs } from "@/routes/schemas/lookup-docs";
import { searchExampleSentences } from "@/services/renshuu";
import { searchRenshuuGrammar } from "@/services/renshuu/grammar";

/**
 * Renshuu proxy routes, mounted under `/api/renshuu`. Forwards example-sentence and grammar lookups to
 * `api.renshuu.org` with the learner's stored API key so the browser never sees the key. Returns 503
 * when no key is configured, 502 when the host is unreachable or rejects the key.
 */
export async function renshuuRoutes(app: FastifyInstance): Promise<void> {
  exampleSearchRoute(app, {
    path: "/api/renshuu/search",
    tag: "renshuu",
    search: searchExampleSentences,
    summary: "Find example sentences on Renshuu",
    description:
      "Read-only search of renshuu.org's example-sentence bank with the stored API key. Text is " +
      "normalized toward common kana spellings and furigana is generated here. Default `limit` 10. Nothing is saved.",
    docs: renshuuExampleDocs,
  });

  // Same query/limit/upstream-error contract as the example search, so it reuses that route helper.
  exampleSearchRoute(app, {
    path: "/api/renshuu/grammar/search",
    tag: "renshuu",
    search: searchRenshuuGrammar,
    summary: "Find grammar entries on Renshuu (to link a grammar point)",
    description:
      "Read-only search of renshuu.org's grammar dictionary with the stored API key. Use it to find the " +
      "`id` for a grammar point's `renshuuGrammarId`: search the point's pattern (e.g. `ましょう`) or an English " +
      "gloss (`without`), pick the entry whose title and meaning match the point's usage, then PATCH " +
      '/api/grammar-points/{id} `{ "renshuuGrammarId": "…" }` **only when the learner asks** to link it. When ' +
      "several entries could fit, show the learner their titles and `url`s and let them choose. Default `limit` 10. " +
      "Nothing is saved.",
    docs: renshuuGrammarSearchDocs,
  });
}
