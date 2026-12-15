import type {
  CondenseDecision,
  CondenseNewPoint,
  CondenseSettledPoint,
  GrammarCondenseExport,
} from "@sentence-bank/types";

import { applyCondenseSchema, planCondense } from "@sentence-bank/types";

import promptMd from "@/content/grammar-condense-prompt.md?raw";

/** What the learner does with one new point. `skip` leaves it new, for a later pass. */
export type ReviewAction = CondenseDecision["action"] | "skip";

/** One new grammar point on the review screen, with what the LLM proposed for it. */
export interface ReviewRow {
  point: CondenseNewPoint;
  /** The LLM's decision, or null when it returned none for this point. */
  decision: CondenseDecision | null;
  /** The merge target, when the decision names one that exists. */
  target: CondenseSettledPoint | null;
  /** The action the row starts on — the proposal when it is usable, otherwise `skip`. */
  initialAction: ReviewAction;
  /** Why the proposal can't be applied as given (it would be refused by the API), else null. */
  problem: string | null;
}

/** The parsed LLM answer, or the reasons it couldn't be read. */
export type ParsedCondense =
  | { ok: true; decisions: CondenseDecision[] }
  | { ok: false; errors: string[] };

/**
 * The text to paste into an LLM: the prompt (minus the file's own how-to header, which is addressed
 * to whoever opens the file, not the model) followed by the export JSON.
 */
export function buildCondensePrompt(data: GrammarCondenseExport): string {
  const marker = "\n---\n";
  const at = promptMd.indexOf(marker);
  const prompt = (at === -1 ? promptMd : promptMd.slice(at + marker.length)).trim();
  return `${prompt}\n\n${JSON.stringify(data, null, 2)}\n`;
}

/**
 * Read an LLM's answer. Tolerates the two things models do despite being told not to — wrapping the
 * JSON in a code fence, and adding a sentence before or after it — by parsing from the first `{` to
 * the last `}`.
 */
export function parseCondenseResult(text: string): ParsedCondense {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) {
    return {
      ok: false,
      errors: ["No JSON object found. Paste the LLM's whole answer."],
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${(err as Error).message}`],
    };
  }

  const result = applyCondenseSchema.safeParse(raw);
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues
        .slice(0, 8)
        .map(i => `${i.path.join(".") || "(root)"}: ${i.message}`),
    };
  }
  return {
    ok: true,
    decisions: result.data.decisions,
  };
}

/**
 * Line the LLM's decisions up against the new points: one row per new point, in export order.
 *
 * Problems are found by running the same {@link planCondense} the API applies, so a row is flagged
 * here exactly when the server would refuse it — the two can't disagree. Decisions about ids that
 * aren't new points are returned separately as `strays` (the model invented or mangled an id).
 */
export function buildReviewRows(
  data: GrammarCondenseExport,
  decisions: CondenseDecision[],
): { rows: ReviewRow[]; strays: CondenseDecision[] } {
  const blank = {
    examples: [],
    easyExamples: [],
    tagId: null,
    tagName: null,
    renshuuGrammarId: null,
  };
  const plan = planCondense(
    [
      ...data.settled.map(p => ({
        ...blank,
        id: p.id,
        status: "settled" as const,
      })),
      ...data.new.map(p => ({
        ...blank,
        id: p.id,
        status: "new" as const,
      })),
    ],
    decisions,
  );

  // Only a point's *first* decision counts (as on the server); a later skip about the same id is
  // the duplicate being refused, not a problem with the first.
  const firstDecision = new Map<string, CondenseDecision>();
  for (const d of decisions) if (!firstDecision.has(d.id)) firstDecision.set(d.id, d);
  const applied = new Set(plan.patches.map(p => p.id));
  const problemById = new Map<string, string>();
  for (const s of plan.skipped) {
    if (!applied.has(s.id) && !problemById.has(s.id)) problemById.set(s.id, s.message);
  }

  const targets = new Map<string, CondenseSettledPoint>(
    [...data.settled, ...data.new].map(p => [p.id, p]),
  );
  const newIds = new Set(data.new.map(p => p.id));

  const rows = data.new.map((point): ReviewRow => {
    const decision = firstDecision.get(point.id) ?? null;
    const problem = decision
      ? (problemById.get(point.id) ?? null)
      : "The LLM returned no decision for this point";
    return {
      point,
      decision,
      target: decision?.intoId ? (targets.get(decision.intoId) ?? null) : null,
      initialAction: decision && !problem ? decision.action : "skip",
      problem,
    };
  });

  return {
    rows,
    strays: [...firstDecision.values()].filter(d => !newIds.has(d.id)),
  };
}

/**
 * The decisions to send, given the action chosen on each row. A row left on its proposed action
 * sends the proposal as-is; one changed to `keep`/`drop` sends just that (the LLM's cleaned-up
 * fields belong to its own proposal, not to the learner's override); `skip` sends nothing.
 */
export function decisionsToApply(
  rows: ReviewRow[],
  actions: Record<string, ReviewAction>,
): CondenseDecision[] {
  return rows.flatMap((row): CondenseDecision[] => {
    const action = actions[row.point.id] ?? row.initialAction;
    if (action === "skip") return [];
    if (row.decision && row.decision.action === action) return [row.decision];
    if (action === "merge") return [];
    return [
      {
        id: row.point.id,
        action,
      },
    ];
  });
}
