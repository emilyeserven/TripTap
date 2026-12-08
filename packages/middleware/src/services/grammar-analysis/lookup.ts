import { and, eq, isNotNull } from "drizzle-orm";

import { db } from "@/db";
import { grammarPoints } from "@/db/schema";

/**
 * Where the analyzer learns which grammar points are vetted.
 *
 * The analyzer only ever returns ids of *vetted* grammar points: rows of the `grammar_points` master
 * table with `status = "settled"` and a `rule_slug` naming the rule in `rules.ts` that proves them.
 * `new` (unvetted AI-derived), `merged` and `dropped` points never surface. A rule that no settled
 * point claims still runs, but its hits are reported as `unrecognized` (`point-not-vetted`) with the
 * slug, so nothing unvetted can leak out as a grammar point id.
 */

export interface VettedGrammarPoint {
  id: string;
  /** Matches a rule's `slug`. */
  slug: string;
  title: string;
  jlpt?: string | null;
  renshuuGrammarId?: string | null;
}

/** Returns every vetted grammar point that has a rule slug. Injected so tests need no database. */
export type VettedGrammarLookup = () => Promise<VettedGrammarPoint[]>;

export const defaultVettedGrammarLookup: VettedGrammarLookup = async () => {
  const rows = await db
    .select({
      id: grammarPoints.id,
      slug: grammarPoints.ruleSlug,
      title: grammarPoints.title,
      renshuuGrammarId: grammarPoints.renshuuGrammarId,
    })
    .from(grammarPoints)
    .where(and(eq(grammarPoints.status, "settled"), isNotNull(grammarPoints.ruleSlug)));
  return rows.flatMap(({ slug, ...rest }) =>
    slug
      ? [
          {
            ...rest,
            slug,
          },
        ]
      : [],
  );
};
