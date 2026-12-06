/**
 * Shared "Grammar Point" domain types — the **master grammar type**.
 *
 * Grammar used to live in two stores that never met: the learner's own `grammar_notes` (curated,
 * keyed to a Grammar Source tag) and `ai_lesson_grammar` (patterns that arrive with an imported AI
 * lesson). A grammar point is the one record both become. Every existing row of either kind is
 * copied in **keeping its id**, so nothing that referenced a note or an AI-lesson pattern needs
 * remapping — {@link GrammarPoint.origin} says which store a point came from.
 *
 * Everything is filled in up front; nothing is held back in a side table. What keeps AI output from
 * reading as curated is {@link GrammarPoint.status}: the learner's notes arrive `settled`, AI-lesson
 * patterns arrive `new`, and the **condensing pass** (export → an LLM proposes → the learner applies)
 * is what folds `new` points into settled ones, promotes them, or drops them.
 */

import type {
  GrammarConstruction,
  GrammarExample,
  GrammarRelation,
  GrammarResourceRef,
} from "./index.js";
import type { JlptLevel } from "./jlpt.js";

import { z } from "zod";

import { grammarExampleSchema } from "./ai-lesson.js";
import { constructionSchema, relationSchema, resourceSchema } from "./grammar-note.js";
import { JLPT_LEVELS } from "./jlpt.js";
import { objectJsonSchema } from "./json-schema.js";

/**
 * Where a point came from: copied from a grammar note (`note`) or an AI-lesson pattern
 * (`ai_lesson`), or created directly as a grammar point with `POST /api/grammar-points` (`created`),
 * which has no row in either old table behind it.
 */
export const GRAMMAR_POINT_ORIGINS = ["note", "ai_lesson", "created"] as const;
export type GrammarPointOrigin = (typeof GRAMMAR_POINT_ORIGINS)[number];

/**
 * Where a point stands in the condensing flow.
 *
 * - `settled` — part of the curated set (every learner-written note starts here).
 * - `new` — filled in but not yet condensed (every AI-lesson pattern starts here).
 * - `merged` — folded into another point; {@link GrammarPoint.mergedIntoId} names it.
 * - `dropped` — judged not worth keeping. The row stays so the AI lesson it came from still reads.
 */
export const GRAMMAR_POINT_STATUSES = ["settled", "new", "merged", "dropped"] as const;
export type GrammarPointStatus = (typeof GRAMMAR_POINT_STATUSES)[number];

/** One grammar usage — the master record for both learner notes and AI-lesson patterns. */
export interface GrammarPoint {
  /** The id of the grammar note or AI-lesson pattern this was copied from, reused as-is. */
  id: string;
  /** The surface form or pattern, e.g. "は" or "〜たいんですが". */
  title: string;
  /** Short descriptor telling this usage apart, e.g. "topic marker". An AI pattern's gloss lands here. */
  nuance: string | null;
  /** Overview / explanation. An AI pattern's note lands here. */
  summary: string | null;
  constructions: GrammarConstruction[];
  relations: GrammarRelation[];
  resources: GrammarResourceRef[];
  /** Example sentences carried over from an AI lesson (or gathered by a merge). */
  examples: GrammarExample[];
  /** Simpler (N4) examples shown at the easy reading level; empty when single-level. */
  easyExamples: GrammarExample[];
  starred: boolean;
  /** Grammar Source tag id, when the point is tied to one. Not unique until points are condensed. */
  tagId: string | null;
  /** Denormalized tag display name. */
  tagName: string | null;
  /**
   * The matching grammar entry's id on renshuu.org, once known — stored so the point never has to be
   * looked up there again.
   */
  renshuuGrammarId: string | null;
  /** The renshuu.org page for {@link renshuuGrammarId} (derived on read), else null. */
  renshuuGrammarUrl: string | null;
  /**
   * JLPT level, as Renshuu tags the linked entry: filled from Renshuu when `renshuuGrammarId` is set
   * (if Renshuu sends one), or set by hand. Null when unknown.
   */
  jlpt: JlptLevel | null;
  /** The sentence analyzer's rule slug for this point, when a rule covers it; else null. */
  ruleSlug: string | null;
  origin: GrammarPointOrigin;
  status: GrammarPointStatus;
  /** The point this one was folded into (`status: "merged"`), else null. */
  mergedIntoId: string | null;
  /** The AI lesson an `ai_lesson`-origin point came from, else null. */
  aiLessonId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** PATCH body for a grammar point. Identity and provenance (`id`, `origin`, `aiLessonId`) are fixed. */
export const updateGrammarPointSchema = z.object({
  title: z.string().min(1),
  nuance: z.string().nullable(),
  summary: z.string().nullable(),
  constructions: z.array(constructionSchema),
  relations: z.array(relationSchema),
  resources: z.array(resourceSchema),
  examples: z.array(grammarExampleSchema),
  easyExamples: z.array(grammarExampleSchema),
  starred: z.boolean(),
  tagId: z.string().min(1).nullable(),
  tagName: z.string().min(1).nullable(),
  // A bare id or a renshuu.org grammar link; the service stores just the id (`parseRenshuuGrammarId`).
  renshuuGrammarId: z.string().min(1).nullable(),
  // Set by hand; otherwise filled from the linked Renshuu entry when Renshuu sends a level.
  jlpt: z.enum(JLPT_LEVELS).nullable(),
  ruleSlug: z.string().min(1).nullable(),
  // "merged" is reachable only through the condensing pass, which also sets `mergedIntoId`.
  status: z.enum(["settled", "new", "dropped"]),
}).partial();

/** JSON Schema (draft-07) for the PATCH body, used verbatim as the route body. */
export const updateGrammarPointJsonSchema = objectJsonSchema(updateGrammarPointSchema);

/**
 * POST body for a grammar point created directly (origin `created`). Only `title` is required.
 * `status` defaults to `settled` (the learner asked for it); `new` files it for the condensing review
 * instead. `merged`/`dropped` make no sense for a point that doesn't exist yet.
 *
 * `constructions`, `relations` and `resources` are left out: they carry client-generated ids and
 * bookmark references, and the plain point view (`GrammarPointView`) doesn't show them, so a point
 * made here would hold data nobody sees.
 */
export const createGrammarPointSchema = updateGrammarPointSchema.omit({
  constructions: true,
  relations: true,
  resources: true,
}).required({
  title: true,
}).extend({
  status: z.enum(["settled", "new"]).optional(),
});

/** JSON Schema (draft-07) for the POST body, used verbatim as the route body. */
export const createGrammarPointJsonSchema = objectJsonSchema(createGrammarPointSchema);

export type CreateGrammarPointInput = z.infer<typeof createGrammarPointSchema>;

/** See `CreateGrammarNoteInput` for why the three list fields are overridden rather than inferred. */
export type UpdateGrammarPointInput = Omit<
  z.infer<typeof updateGrammarPointSchema>,
  "constructions" | "relations" | "resources"
> & {
  constructions?: GrammarConstruction[];
  relations?: GrammarRelation[];
  resources?: GrammarResourceRef[];
};

/* ── Condensing pass ─────────────────────────────────────────────────────────────────────────── */

/** A settled point as the condensing prompt sees it: enough to recognise a duplicate, no more. */
export interface CondenseSettledPoint {
  id: string;
  title: string;
  nuance: string | null;
  summary: string | null;
  tagName: string | null;
}

/** A not-yet-condensed point as the condensing prompt sees it. */
export interface CondenseNewPoint extends CondenseSettledPoint {
  examples: GrammarExample[];
  /** Title of the AI lesson it came from, for context; null when the lesson is gone. */
  aiLessonTitle: string | null;
}

/** The JSON handed to the LLM by `GET /api/grammar-points/condense/export`. */
export interface GrammarCondenseExport {
  /** The curated set. Merge targets come from here (or from a `new` point being kept). */
  settled: CondenseSettledPoint[];
  /** The points to condense — one decision is expected for each. */
  new: CondenseNewPoint[];
}

/**
 * One decision about one `new` point, as the condensing prompt returns it.
 *
 * - `merge` — the same usage as `intoId`; fold this point into that one.
 * - `keep` — a real, distinct point; promote it to settled, optionally with cleaned-up fields.
 * - `drop` — not worth keeping (malformed, trivial, not a grammar point).
 */
export const condenseDecisionSchema = z.object({
  id: z.guid(),
  action: z.enum(["merge", "keep", "drop"]),
  /** Required for `merge`: the point to fold into. */
  intoId: z.guid().optional(),
  /** Optional cleaned-up fields for `keep`. Ignored for the other actions. */
  title: z.string().min(1).optional(),
  nuance: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  /** One line on why — shown to the learner, never stored. */
  reason: z.string().optional(),
});
export type CondenseDecision = z.infer<typeof condenseDecisionSchema>;

/** Body of `POST /api/grammar-points/condense/apply`. */
export const applyCondenseSchema = z.object({
  decisions: z.array(condenseDecisionSchema).min(1),
});
export const applyCondenseJsonSchema = objectJsonSchema(applyCondenseSchema);
export type ApplyCondenseInput = z.infer<typeof applyCondenseSchema>;

/** A decision that could not be applied, and why. The rest of the batch is still applied. */
export interface CondenseSkip {
  id: string;
  message: string;
}

/** What `POST /api/grammar-points/condense/apply` did. */
export interface ApplyCondenseResult {
  merged: number;
  kept: number;
  dropped: number;
  skipped: CondenseSkip[];
}

/** The slice of a point the condensing planner reads. */
export type CondensePlanPoint = Pick<
  GrammarPoint,
  "id" | "status" | "examples" | "easyExamples" | "tagId" | "tagName" | "renshuuGrammarId"
>;

/** The column changes one applied decision makes to one point. */
export interface CondensePatch {
  id: string;
  set: Partial<Pick<
    GrammarPoint,
    | "status" | "mergedIntoId" | "title" | "nuance" | "summary"
    | "examples" | "easyExamples" | "tagId" | "tagName" | "renshuuGrammarId"
  >>;
}

/** The outcome of planning a batch: what to write, the tallies, and what was skipped. */
export interface CondensePlan extends ApplyCondenseResult {
  patches: CondensePatch[];
}

/** Append `extra` to `base`, skipping any example whose Japanese line is already present. */
function mergeExamples(base: GrammarExample[], extra: GrammarExample[]): GrammarExample[] {
  const seen = new Set(base.map(e => e.jp));
  const merged = [...base];
  for (const example of extra) {
    if (seen.has(example.jp)) continue;
    seen.add(example.jp);
    merged.push(example);
  }
  return merged;
}

/**
 * Turn a batch of condensing decisions into row patches — pure, so the API and its tests agree on
 * the rules without a database.
 *
 * The rules that keep an LLM's output from damaging the curated set:
 *
 * - only a `new` point can be decided on — a settled point is never merged away or dropped here;
 * - a merge target must exist and be `settled`, or be a `new` point this same batch keeps;
 * - a merge never overwrites the target's own text. It only **adds**: the source's examples the
 *   target doesn't already have, and its tag / Renshuu id where the target has none;
 * - a bad decision is skipped with a message rather than failing the batch.
 */
export function planCondense(points: CondensePlanPoint[], decisions: CondenseDecision[]): CondensePlan {
  const byId = new Map(points.map(p => [p.id, p]));
  const keptInBatch = new Set(decisions.filter(d => d.action === "keep").map(d => d.id));
  const decided = new Set<string>();
  // Targets accumulate across merges, so two sources folding into one point both land.
  const targetPatches = new Map<string, CondensePatch>();
  const plan: CondensePlan = {
    merged: 0,
    kept: 0,
    dropped: 0,
    skipped: [],
    patches: [],
  };
  const skip = (id: string, message: string) => plan.skipped.push({
    id,
    message,
  });

  for (const decision of decisions) {
    const point = byId.get(decision.id);
    if (!point) {
      skip(decision.id, "No grammar point with this id");
      continue;
    }
    if (point.status !== "new") {
      skip(decision.id, `Only new points can be condensed (this one is ${point.status})`);
      continue;
    }
    if (decided.has(decision.id)) {
      skip(decision.id, "More than one decision for this point; only the first was applied");
      continue;
    }

    if (decision.action === "drop") {
      decided.add(decision.id);
      plan.dropped += 1;
      plan.patches.push({
        id: point.id,
        set: {
          status: "dropped",
        },
      });
      continue;
    }

    if (decision.action === "keep") {
      decided.add(decision.id);
      plan.kept += 1;
      const set: CondensePatch["set"] = {
        status: "settled",
      };
      if (decision.title !== undefined) set.title = decision.title;
      if (decision.nuance !== undefined) set.nuance = decision.nuance;
      if (decision.summary !== undefined) set.summary = decision.summary;
      plan.patches.push({
        id: point.id,
        set,
      });
      continue;
    }

    const target = decision.intoId ? byId.get(decision.intoId) : undefined;
    if (!decision.intoId || !target) {
      skip(decision.id, "A merge needs an intoId naming an existing grammar point");
      continue;
    }
    if (target.id === point.id) {
      skip(decision.id, "A point cannot be merged into itself");
      continue;
    }
    if (target.status !== "settled" && !(target.status === "new" && keptInBatch.has(target.id))) {
      skip(decision.id, "The merge target must be a settled point, or a new point this batch keeps");
      continue;
    }

    decided.add(decision.id);
    plan.merged += 1;
    plan.patches.push({
      id: point.id,
      set: {
        status: "merged",
        mergedIntoId: target.id,
      },
    });

    const targetPatch = targetPatches.get(target.id) ?? {
      id: target.id,
      set: {},
    };
    targetPatches.set(target.id, targetPatch);
    targetPatch.set.examples = mergeExamples(targetPatch.set.examples ?? target.examples, point.examples);
    targetPatch.set.easyExamples = mergeExamples(
      targetPatch.set.easyExamples ?? target.easyExamples,
      point.easyExamples,
    );
    if (!target.tagId && !targetPatch.set.tagId && point.tagId) {
      targetPatch.set.tagId = point.tagId;
      targetPatch.set.tagName = point.tagName;
    }
    if (!target.renshuuGrammarId && !targetPatch.set.renshuuGrammarId && point.renshuuGrammarId) {
      targetPatch.set.renshuuGrammarId = point.renshuuGrammarId;
    }
  }

  // A kept target's own patch and its merge patch are separate entries; the writer applies both.
  plan.patches.push(...targetPatches.values());
  return plan;
}

/** Lower-cased, with the 〜/~ pattern markers and whitespace dropped, so "〜ても" matches "ても". */
function grammarSearchText(value: string): string {
  return value.toLowerCase().replace(/[〜～~\s]/g, "");
}

/**
 * True when every word of `q` appears in the point's title, summary, tag name or a construction's
 * pattern/meaning. Backs `GET /api/grammar-points?q=`, so an LLM can turn "I want to work on 〜ても"
 * into a point id without fetching the whole list.
 */
export function grammarPointMatches(point: GrammarPoint, q: string): boolean {
  const words = q.split(/\s+/).map(grammarSearchText).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = grammarSearchText([
    point.title,
    point.summary ?? "",
    point.tagName ?? "",
    ...point.constructions.flatMap(c => [c.pattern, c.meaning ?? ""]),
  ].join("\u0000"));
  return words.every(word => haystack.includes(word));
}

/**
 * The live point (`settled` or `new`) a new one would duplicate: same title (ignoring case, 〜 and
 * spaces) and same nuance (ignoring case and surrounding spaces; no nuance matches only no nuance).
 * Two usages of one form, like は as topic and は as contrast, differ by nuance, so they don't clash.
 * Backs the 409 on `POST /api/grammar-points`.
 */
export function findDuplicateGrammarPoint<P extends Pick<GrammarPoint, "title" | "nuance" | "status">>(
  points: readonly P[],
  candidate: { title: string;
    nuance?: string | null; },
): P | undefined {
  const title = grammarSearchText(candidate.title);
  const nuance = (candidate.nuance ?? "").trim().toLowerCase();
  return points.find(p =>
    (p.status === "settled" || p.status === "new")
    && grammarSearchText(p.title) === title
    && (p.nuance ?? "").trim().toLowerCase() === nuance);
}
