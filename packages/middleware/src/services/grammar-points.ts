import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import {
  type ApplyCondenseResult,
  type CondenseDecision,
  type CreateGrammarPointInput,
  findDuplicateGrammarPoint,
  type GrammarCondenseExport,
  type GrammarPoint,
  type GrammarPointStatus,
  type JlptLevel,
  grammarPointMatches,
  planCondense,
  parseRenshuuGrammarId,
  renshuuGrammarUrl,
  type UpdateGrammarPointInput,
} from "@sentence-bank/types";
import { db } from "@/db";
import { RULES } from "@/services/grammar-analysis/rules";
import { fetchRenshuuGrammarJlpt } from "@/services/renshuu/grammar";
import { aiLessons, grammarPoints, type GrammarPointRow } from "@/db/schema";
import { toIso } from "@/services/rows";

/**
 * The master grammar type: one `grammar_points` row per grammar usage, filled from both the
 * learner's `grammar_notes` and the AI-lesson `ai_lesson_grammar` patterns.
 *
 * Those two tables are still where grammar is *written* (the note editor, the AI-lesson import), so
 * until the readers move over this service re-syncs from them on read — see
 * {@link syncGrammarPoints}. That keeps the master table complete without touching either write
 * path, and it is the only part of this file that goes away when the old tables are dropped.
 */

/** Map a DB row to the shared `GrammarPoint` wire type (jsonb arrays coalesced to `[]`). */
function toGrammarPoint(row: GrammarPointRow): GrammarPoint {
  return {
    id: row.id,
    title: row.title,
    nuance: row.nuance,
    summary: row.summary,
    constructions: row.constructions ?? [],
    relations: row.relations ?? [],
    resources: row.resources ?? [],
    examples: row.examples ?? [],
    easyExamples: row.easyExamples ?? [],
    starred: row.starred,
    tagId: row.tagId,
    tagName: row.tagName,
    renshuuGrammarId: row.renshuuGrammarId,
    renshuuGrammarUrl: row.renshuuGrammarId ? renshuuGrammarUrl(row.renshuuGrammarId) : null,
    jlpt: row.jlpt ?? null,
    ruleSlug: row.ruleSlug,
    origin: row.origin,
    status: row.status,
    mergedIntoId: row.mergedIntoId,
    aiLessonId: row.aiLessonId,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

/**
 * Bring `grammar_points` up to date with the two source tables. Idempotent; three statements.
 *
 * - **Notes** are upserted: the note editor is still the write path, so a note-origin point's own
 *   text follows its note. Columns only the master type has (`renshuu_grammar_id`, `status`,
 *   `examples` gathered by a merge) are left alone.
 * - **AI-lesson patterns** are inserted once and never overwritten, so what the condensing pass
 *   did to a point survives the next sync.
 * - A note-origin point whose note was deleted is removed; an AI-origin point deliberately
 *   outlives its lesson.
 *
 * The inserts mirror `drizzle/0085_grammar_points_backfill.sql`, which did the first fill.
 */
export async function syncGrammarPoints(): Promise<void> {
  await db.execute(sql`
    INSERT INTO grammar_points (
      id, title, nuance, summary, constructions, relations, resources,
      starred, tag_id, tag_name, origin, status, created_at, updated_at
    )
    SELECT
      n.id, n.title, n.nuance, n.summary, n.constructions, n.relations, n.resources,
      n.starred, n.tag_id, n.tag_name, 'note', 'settled', n.created_at, n.updated_at
    FROM grammar_notes n
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      nuance = EXCLUDED.nuance,
      summary = EXCLUDED.summary,
      constructions = EXCLUDED.constructions,
      relations = EXCLUDED.relations,
      resources = EXCLUDED.resources,
      starred = EXCLUDED.starred,
      tag_id = EXCLUDED.tag_id,
      tag_name = EXCLUDED.tag_name,
      updated_at = EXCLUDED.updated_at
    WHERE grammar_points.origin = 'note'
      AND grammar_points.updated_at < EXCLUDED.updated_at
  `);
  await db.execute(sql`
    INSERT INTO grammar_points (
      id, title, nuance, summary, examples, easy_examples,
      tag_id, tag_name, origin, status, ai_lesson_id, created_at, updated_at
    )
    SELECT
      g.id, g.pat, g.gloss, g.note, g.examples, g.easy_examples,
      g.grammar_terms->0->>'id', g.grammar_terms->0->>'name',
      'ai_lesson', 'new', g.ai_lesson_id, l.created_at, l.created_at
    FROM ai_lesson_grammar g
    JOIN ai_lessons l ON l.id = g.ai_lesson_id
    ON CONFLICT (id) DO NOTHING
  `);
  await db.execute(sql`
    DELETE FROM grammar_points p
    WHERE p.origin = 'note'
      AND NOT EXISTS (SELECT 1 FROM grammar_notes n WHERE n.id = p.id)
  `);
}

/** Every grammar point (optionally one status, optionally matching `q`), alphabetically by title. */
export async function listGrammarPoints(status?: GrammarPointStatus, q?: string): Promise<GrammarPoint[]> {
  await syncGrammarPoints();
  const query = db.select().from(grammarPoints);
  const rows = await (status ? query.where(eq(grammarPoints.status, status)) : query)
    .orderBy(asc(grammarPoints.title), asc(grammarPoints.createdAt));
  const points = rows.map(toGrammarPoint);
  return q?.trim() ? points.filter(point => grammarPointMatches(point, q)) : points;
}

/** One grammar point by id, or null. */
export async function getGrammarPoint(id: string): Promise<GrammarPoint | null> {
  await syncGrammarPoints();
  const [row] = await db.select().from(grammarPoints).where(eq(grammarPoints.id, id));
  return row ? toGrammarPoint(row) : null;
}

/** `POST /api/grammar-points` would duplicate this live point (same title and nuance). */
export class GrammarPointExistsError extends Error {
  constructor(readonly existing: GrammarPoint) {
    super("A grammar point with this title and nuance already exists");
    this.name = "GrammarPointExistsError";
  }
}

/** The `ruleSlug` names no analyzer rule. */
export class UnknownRuleSlugError extends Error {
  constructor(readonly ruleSlug: string) {
    super(`Unknown ruleSlug \`${ruleSlug}\`: see GET /api/grammar/rules`);
    this.name = "UnknownRuleSlugError";
  }
}

/** The `renshuuGrammarId` is neither a Renshuu grammar id nor a renshuu.org grammar link. */
export class InvalidRenshuuGrammarIdError extends Error {
  constructor(readonly value: string) {
    super(`renshuuGrammarId \`${value}\` is not a Renshuu grammar id or a renshuu.org/grammar/… link`);
    this.name = "InvalidRenshuuGrammarIdError";
  }
}

/**
 * Which Renshuu entry a write should read the JLPT tag of, or null for none. Only an entry the point
 * hasn't been checked against yet (`jlptRenshuuId`) is asked about, so a level is looked up once and
 * then kept in TripTap; a write that sets `jlpt` itself needs no lookup.
 */
export function renshuuJlptLookupFor(
  input: { renshuuGrammarId?: string | null;
    jlpt?: JlptLevel | null; },
  existing: { jlptRenshuuId: string | null } | null,
): string | null {
  if (!input.renshuuGrammarId || input.jlpt !== undefined) return null;
  return existing?.jlptRenshuuId === input.renshuuGrammarId ? null : input.renshuuGrammarId;
}

/**
 * Add Renshuu's JLPT tag to a write that links an entry not looked up yet (best effort, never fails
 * the write). Renshuu's level replaces the stored one; an answer without a level leaves it as is. An
 * answer either way records the entry as checked, so it isn't asked about again.
 */
async function withRenshuuJlpt<T extends { renshuuGrammarId?: string | null;
  jlpt?: JlptLevel | null; }>(
  input: T,
  existing: { jlptRenshuuId: string | null } | null,
): Promise<T & { jlptRenshuuId?: string }> {
  const lookup = renshuuJlptLookupFor(input, existing);
  if (!lookup) return input;
  const {
    answered, jlpt,
  } = await fetchRenshuuGrammarJlpt(lookup);
  if (!answered) return input;
  return {
    ...input,
    ...(jlpt
      ? {
        jlpt,
      }
      : {}),
    jlptRenshuuId: lookup,
  };
}

/** Most points one refresh asks Renshuu about, to stay well inside its rate limit. */
const JLPT_REFRESH_BATCH = 20;

/**
 * Read the JLPT tag of every linked entry not checked yet (points linked before levels were read, or
 * while Renshuu was unreachable). Asks about at most {@link JLPT_REFRESH_BATCH} per call. An entry is
 * checked once: its level (or the lack of one) is kept in TripTap and never asked about again.
 */
export async function refreshRenshuuJlpt(): Promise<{ checked: number;
  filled: number;
  remaining: number; }> {
  await syncGrammarPoints();
  const unchecked = await db
    .select({
      id: grammarPoints.id,
      renshuuGrammarId: grammarPoints.renshuuGrammarId,
    })
    .from(grammarPoints)
    .where(and(
      isNotNull(grammarPoints.renshuuGrammarId),
      or(isNull(grammarPoints.jlptRenshuuId), ne(grammarPoints.jlptRenshuuId, grammarPoints.renshuuGrammarId)),
    ))
    .orderBy(asc(grammarPoints.title));
  const batch = unchecked.slice(0, JLPT_REFRESH_BATCH);
  let checked = 0;
  let filled = 0;
  for (const point of batch) {
    const id = point.renshuuGrammarId!;
    const {
      answered, jlpt,
    } = await fetchRenshuuGrammarJlpt(id);
    if (!answered) continue;
    checked++;
    if (jlpt) filled++;
    await db.update(grammarPoints).set({
      ...(jlpt
        ? {
          jlpt,
        }
        : {}),
      jlptRenshuuId: id,
      updatedAt: new Date(),
    }).where(eq(grammarPoints.id, point.id));
  }
  return {
    checked,
    filled,
    remaining: unchecked.length - checked,
  };
}

/** Reduce a pasted Renshuu id or link to the id; `undefined`/null pass through. */
function normalizeRenshuuGrammarId<T extends { renshuuGrammarId?: string | null }>(input: T): T {
  const value = input.renshuuGrammarId;
  if (value === undefined || value === null) return input;
  const id = parseRenshuuGrammarId(value);
  if (!id) throw new InvalidRenshuuGrammarIdError(value);
  return {
    ...input,
    renshuuGrammarId: id,
  };
}

/**
 * Create a grammar point directly (origin `created`), with no grammar note or AI-lesson pattern
 * behind it, so {@link syncGrammarPoints} never touches it. `status` defaults to `settled`.
 *
 * Throws {@link GrammarPointExistsError} when a `settled` or `new` point already has the same title
 * and nuance (see `findDuplicateGrammarPoint`), and {@link UnknownRuleSlugError} for a `ruleSlug` no
 * analyzer rule has, and {@link InvalidRenshuuGrammarIdError} for an unreadable `renshuuGrammarId`.
 */
export async function createGrammarPoint(raw: CreateGrammarPointInput): Promise<GrammarPoint> {
  const normalized = normalizeRenshuuGrammarId(raw);
  if (normalized.ruleSlug && !RULES.some(rule => rule.slug === normalized.ruleSlug)) {
    throw new UnknownRuleSlugError(normalized.ruleSlug);
  }
  await syncGrammarPoints();
  const live = await db
    .select()
    .from(grammarPoints)
    .where(inArray(grammarPoints.status, ["settled", "new"]));
  const duplicate = findDuplicateGrammarPoint(live, normalized);
  if (duplicate) throw new GrammarPointExistsError(toGrammarPoint(duplicate));

  const input = await withRenshuuJlpt(normalized, null);
  const [row] = await db
    .insert(grammarPoints)
    .values({
      ...input,
      title: input.title.trim(),
      origin: "created",
      status: input.status ?? "settled",
    })
    .returning();
  return toGrammarPoint(row);
}

/**
 * Patch one grammar point; null when the id doesn't exist. A `renshuuGrammarId` may be a link; only
 * the id is stored ({@link InvalidRenshuuGrammarIdError} when it is neither).
 */
export async function updateGrammarPoint(
  id: string,
  raw: UpdateGrammarPointInput,
): Promise<GrammarPoint | null> {
  const normalized = normalizeRenshuuGrammarId(raw);
  await syncGrammarPoints();
  const [existing] = await db
    .select({
      jlptRenshuuId: grammarPoints.jlptRenshuuId,
    })
    .from(grammarPoints)
    .where(eq(grammarPoints.id, id));
  if (!existing) return null;
  const input = await withRenshuuJlpt(normalized, existing);
  const [row] = await db
    .update(grammarPoints)
    .set({
      ...input,
      updatedAt: new Date(),
    })
    .where(eq(grammarPoints.id, id))
    .returning();
  return row ? toGrammarPoint(row) : null;
}

/** The JSON the condensing prompt works from: the settled set, and every point still `new`. */
export async function exportForCondensing(): Promise<GrammarCondenseExport> {
  await syncGrammarPoints();
  const rows = await db
    .select({
      point: grammarPoints,
      aiLessonTitle: aiLessons.title,
    })
    .from(grammarPoints)
    .leftJoin(aiLessons, eq(aiLessons.id, grammarPoints.aiLessonId))
    .where(inArray(grammarPoints.status, ["settled", "new"]))
    .orderBy(asc(grammarPoints.title), asc(grammarPoints.createdAt));

  const result: GrammarCondenseExport = {
    settled: [],
    new: [],
  };
  for (const {
    point, aiLessonTitle,
  } of rows) {
    const brief = {
      id: point.id,
      title: point.title,
      nuance: point.nuance,
      summary: point.summary,
      tagName: point.tagName,
    };
    if (point.status === "settled") {
      result.settled.push(brief);
    }
    else {
      result.new.push({
        ...brief,
        examples: point.examples ?? [],
        aiLessonTitle,
      });
    }
  }
  return result;
}

/**
 * Apply a batch of condensing decisions in one transaction. The rules live in the shared
 * {@link planCondense}; this only loads the points involved and writes the patches it returns.
 */
export async function applyCondensing(decisions: CondenseDecision[]): Promise<ApplyCondenseResult> {
  await syncGrammarPoints();
  const ids = [...new Set(decisions.flatMap(d => (d.intoId ? [d.id, d.intoId] : [d.id])))];
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(grammarPoints).where(inArray(grammarPoints.id, ids));
    const {
      patches, ...result
    } = planCondense(rows.map(toGrammarPoint), decisions);
    const now = new Date();
    for (const patch of patches) {
      await tx
        .update(grammarPoints)
        .set({
          ...patch.set,
          updatedAt: now,
        })
        .where(eq(grammarPoints.id, patch.id));
    }
    return result;
  });
}
