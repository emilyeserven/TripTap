/**
 * Where the analyzer learns which grammar points are vetted.
 *
 * The analyzer only ever returns ids of *vetted* grammar points. Those live in the `grammar_points`
 * master table (PR #308), where `status = "settled"` is the vetted state and `"new"` is an unvetted
 * AI-derived candidate. Until that table is merged — and has a `rule_slug` column linking a point to
 * the rule in `rules.ts` that proves it — the default lookup returns no points, so every rule hit is
 * reported as `unrecognized` (`point-not-vetted`) with its slug. That is the vetting gate working as
 * designed: nothing unvetted can leak out as a grammar point id.
 *
 * Once both exist, replace {@link defaultVettedGrammarLookup} with:
 *
 *   db.select({ id, slug: ruleSlug, title, renshuuGrammarId }).from(grammarPoints)
 *     .where(and(eq(grammarPoints.status, "settled"), isNotNull(grammarPoints.ruleSlug)))
 */

export interface VettedGrammarPoint {
  id: string;
  /** Matches a rule's `slug`. */
  slug: string;
  title: string;
  jlpt?: string | null;
  renshuuGrammarId?: string | null;
}

/** Returns every vetted grammar point that has a slug. Injected so tests need no database. */
export type VettedGrammarLookup = () => Promise<VettedGrammarPoint[]>;

export const defaultVettedGrammarLookup: VettedGrammarLookup = async () => [];
