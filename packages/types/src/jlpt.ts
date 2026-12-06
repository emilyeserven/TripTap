/** JLPT levels, easiest first. */
export const JLPT_LEVELS = ["N5", "N4", "N3", "N2", "N1"] as const;
export type JlptLevel = (typeof JLPT_LEVELS)[number];

/**
 * A JLPT level from whatever a source sends: `N5`, `n5`, `JLPT N5`, `jlpt-n5`, or a bare `5`.
 * Null for anything else (an empty value, `N6`, a list of several levels).
 */
export function parseJlptLevel(raw: unknown): JlptLevel | null {
  if (typeof raw === "number") return Number.isInteger(raw) && raw >= 1 && raw <= 5 ? `N${raw}` as JlptLevel : null;
  if (typeof raw !== "string") return null;
  const m = /^(?:jlpt[\s_-]*)?n?\s*([1-5])$/i.exec(raw.trim());
  return m ? `N${m[1]}` as JlptLevel : null;
}
