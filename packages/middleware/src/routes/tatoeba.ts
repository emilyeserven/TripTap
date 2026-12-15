import type { FastifyInstance } from "fastify";

import { exampleSearchRoute } from "@/routes/example-search";
import { tatoebaExampleDocs } from "@/routes/schemas/lookup-docs";
import { searchExampleSentences } from "@/services/tatoeba";

/**
 * Tatoeba proxy routes, mounted under `/api/tatoeba`. Forwards an example-sentence lookup to
 * `api.tatoeba.org` so the browser never reaches it directly. An unreachable host returns 502.
 */
export async function tatoebaRoutes(app: FastifyInstance): Promise<void> {
  exampleSearchRoute(app, {
    path: "/api/tatoeba/search",
    tag: "tatoeba",
    search: searchExampleSentences,
    summary: "Find example sentences on Tatoeba",
    description:
      "Searches tatoeba.org for Japanese sentences with English translations and furigana. No key " +
      "needed. Default `limit` 5. Check each result's `license` before reusing it. Nothing is saved.",
    docs: tatoebaExampleDocs,
  });
}
