import type {
  AnswerSheet,
  AnswerSheetEntry,
  LearningArea,
  QuestionSheet,
  QuestionSheetPartRef,
} from "@sentence-bank/types";

import {
  questionSheetSlots,
  questionLeafSlots,
  FLAT_SHEET_PART_ID,
  questionSheetPartSlots,
  hiddenSlotIds,
  visibleSlots,
  isAnswerSheetComplete,
  answerSheetMeetsDueDate,
  dueDateMet,
  emptyAnswerEntry,
} from "@sentence-bank/types";

import { formatDueDate } from "@/lib/due-date";
import { compareSheetPosition } from "@/lib/question-sheets";
import { sectionRangeLabel } from "@/lib/sections";

// Slot/completion logic is shared with the API (types/src/answer-sheet-slots.ts); re-exported so
// existing client imports keep working.
export {
  questionSheetSlots,
  questionLeafSlots,
  FLAT_SHEET_PART_ID,
  questionSheetPartSlots,
  hiddenSlotIds,
  visibleSlots,
  isAnswerSheetComplete,
  answerSheetMeetsDueDate,
  dueDateMet,
  emptyAnswerEntry,
};
export type {
  QuestionSheetSlot,
  QuestionLeafSlot,
  QuestionSheetPartRef,
  QuestionSheetPartSlots,
} from "@sentence-bank/types";

/**
 * The top-level questions of a list-layout sheet, as targetable "parts" (id + label). Grid sheets have
 * no parts to single out, so this returns `[]` for them.
 */
export function questionSheetParts(qs: QuestionSheet): QuestionSheetPartRef[] {
  if (qs.layout === "grid") return [];
  return questionSheetPartSlots(qs).map(p => ({
    id: p.id,
    label: p.label,
  }));
}

/** Per-part fill progress for an answer sheet (a "part" = one top-level question). */
export interface AnswerSheetPartProgress {
  questionId: string;
  label: string;
  /** The first answer slot of the part — an anchor to scroll/jump to. */
  firstSlotId: string | null;
  filled: number;
  total: number;
  complete: boolean;
  /** True when this part is hidden for the attempt (excluded from answering & scoring). */
  hidden: boolean;
}

/**
 * Progress through an answer sheet, part by part — how many of each top-level question's slots have a
 * value. Lets the UI show partial completion ("Part 1 done, parts 2–3 to go") without any stored state.
 * A grid sheet is reported as a single part. Each part carries a `hidden` flag from the attempt's
 * `hiddenPartIds`; callers decide whether to skip hidden parts.
 */
export function answerSheetParts(qs: QuestionSheet, as: AnswerSheet): AnswerSheetPartProgress[] {
  const byId = new Map(as.entries.map(e => [e.slotId, e] as const));
  const hidden = new Set(as.hiddenPartIds ?? []);
  return questionSheetPartSlots(qs).map((part) => {
    const filled = part.slotIds.filter(
      id => (byId.get(id)?.value.trim().length ?? 0) > 0,
    ).length;
    return {
      questionId: part.id,
      label: part.label,
      firstSlotId: part.slotIds[0] ?? null,
      filled,
      total: part.slotIds.length,
      complete: part.slotIds.length > 0 && filled === part.slotIds.length,
      hidden: hidden.has(part.id),
    };
  });
}

/** A graded score for one part of an answer sheet (a "part" = one top-level question). */
export interface AnswerSheetPartScore {
  questionId: string;
  label: string;
  correct: number;
  graded: number;
  total: number;
  hidden: boolean;
}

/**
 * Tally an answer sheet part by part: each top-level question's `correct` / `graded` / `total` slot
 * counts, plus whether it's hidden. Hidden parts are still returned (flagged) so the edit UI can list
 * them; score displays filter them out. Mirrors {@link answerSheetScore} at the part grain.
 */
export function answerSheetPartScores(qs: QuestionSheet, as: AnswerSheet): AnswerSheetPartScore[] {
  const byId = new Map(as.entries.map(e => [e.slotId, e] as const));
  const hidden = new Set(as.hiddenPartIds ?? []);
  return questionSheetPartSlots(qs).map((part) => {
    let correct = 0;
    let graded = 0;
    for (const id of part.slotIds) {
      const verdict = byId.get(id)?.correct;
      if (verdict === true) {
        correct += 1;
        graded += 1;
      }
      else if (verdict === false) {
        graded += 1;
      }
    }
    return {
      questionId: part.id,
      label: part.label,
      correct,
      graded,
      total: part.slotIds.length,
      hidden: hidden.has(part.id),
    };
  });
}

/** A graded score for an answer sheet: how many slots were marked correct, graded, and total. */
export interface AnswerSheetScore {
  /** Slots whose entry verdict is `correct === true`. */
  correct: number;
  /** Slots that have been reviewed (a verdict of true or false was recorded). */
  graded: number;
  /** Total answerable slots on the linked question sheet. */
  total: number;
}

/**
 * Tally an answer sheet against its question sheet: `correct` (verdict true), `graded` (verdict set
 * either way), and `total` slots — over the slots still in play (hidden parts excluded). Callers decide
 * whether to show it — typically only once the sheet {@link isAnswerSheetComplete is complete} and at
 * least one entry has been graded.
 */
export function answerSheetScore(qs: QuestionSheet, as: AnswerSheet): AnswerSheetScore {
  const slots = visibleSlots(qs, as);
  const byId = new Map(as.entries.map(e => [e.slotId, e] as const));
  let correct = 0;
  let graded = 0;
  for (const s of slots) {
    const verdict = byId.get(s.id)?.correct;
    if (verdict === true) {
      correct += 1;
      graded += 1;
    }
    else if (verdict === false) {
      graded += 1;
    }
  }
  return {
    correct,
    graded,
    total: slots.length,
  };
}

/**
 * A question sheet's display title. When the sheet is tied to a specific resource **and** section(s),
 * those identify it best, so we show "<resource> — <first> – <last>" (a range across the attached
 * sections, in their stored order) in preference to whatever was typed as the title (which is often a
 * rougher hand-entered name). A single section shows its own label. Falls back to the stored title
 * otherwise. Display-only — the stored `title` is left untouched and still used for search.
 */
export function questionSheetDisplayTitle(
  qs: Pick<QuestionSheet, "title" | "bookmarkTitle" | "sections">,
): string {
  const range = sectionRangeLabel(qs.sections);
  if (qs.bookmarkTitle && range) {
    return `${qs.bookmarkTitle} — ${range}`;
  }
  return qs.title;
}

/**
 * An answer sheet's title with a leading resource-title prefix stripped — for display inside a book
 * group, where the resource title is already the group heading (e.g. "Genki I — L3 vocab — 8/1/2026"
 * shows as "L3 vocab — 8/1/2026"). Removes a case-insensitive leading `resourceTitle` plus a following
 * dash/whitespace separator. Returns the full title when it doesn't start with the prefix, when there's
 * no resource title, or when stripping would leave nothing (the title was just the resource name).
 */
export function answerSheetTitleWithoutResource(
  title: string | null,
  resourceTitle: string | null,
): string {
  const full = title ?? "Answer sheet";
  const prefix = resourceTitle?.trim();
  if (!prefix || !full.toLowerCase().startsWith(prefix.toLowerCase())) return full;
  const rest = full.slice(prefix.length).replace(/^\s*[—–-]\s*/, "").trim();
  return rest.length > 0 ? rest : full;
}

/**
 * The label for an answer sheet inside its book group: the parent question sheet's section names joined
 * with the attempt's associated date — e.g. "L3 vocab — Aug 1, 2026". The book title is already the
 * group heading, so it's left out. Falls back to the sheet's resource-stripped title when it has no
 * sections, and omits the date when the attempt isn't dated.
 */
export function answerSheetSectionDateLabel(
  answerSheet: Pick<AnswerSheet, "title" | "date">,
  questionSheet: Pick<QuestionSheet, "title" | "bookmarkTitle" | "sections"> | undefined,
): string {
  const sections = questionSheet?.sections ?? [];
  const name = sections.length > 0
    ? sections.map(s => s.label).join(", ")
    : answerSheetTitleWithoutResource(
      questionSheet ? questionSheetDisplayTitle(questionSheet) : answerSheet.title,
      questionSheet?.bookmarkTitle ?? null,
    );
  const date = answerSheet.date ? formatDueDate(answerSheet.date) : null;
  return date ? `${name} — ${date}` : name;
}

/**
 * Build a default answer-sheet title from its question sheet, considering which parts are in play. When
 * a strict, non-empty subset of the sheet's parts is included (some are in `hiddenPartIds`), the
 * included parts are named — "Genki 3 — Parts 1, 3 — 8/1/2026"; otherwise it's just the sheet title and
 * date. Grid sheets (no parts) always get the plain form. `now` is injectable for testing.
 */
export function generateAnswerSheetTitle(
  qs: QuestionSheet,
  hiddenPartIds: string[] = [],
  now: Date = new Date(),
): string {
  const base = questionSheetDisplayTitle(qs).trim() || "Answer sheet";
  const date = now.toLocaleDateString();
  const parts = questionSheetParts(qs);
  const hidden = new Set(hiddenPartIds);
  const included = parts
    .map((part, index) => ({
      part,
      number: index + 1,
    }))
    .filter(({
      part,
    }) => !hidden.has(part.id));
  // Only annotate when the attempt covers a strict, non-empty subset of the parts.
  if (parts.length > 1 && included.length > 0 && included.length < parts.length) {
    const numbers = included.map(i => i.number);
    const label = numbers.length === 1 ? `Part ${numbers[0]}` : `Parts ${numbers.join(", ")}`;
    return `${base} — ${label} — ${date}`;
  }
  return `${base} — ${date}`;
}

/** How far along a question sheet is, judged from its answer sheets. */
export type QuestionSheetProgress = "not-started" | "in-progress" | "finished";

/**
 * A question sheet's progress across all its attempts: `finished` when any attempt has every in-play
 * slot filled ({@link isAnswerSheetComplete}); otherwise `in-progress` when some attempt has at least
 * one answered slot ({@link isEntryAnswered}); otherwise `not-started` (no attempts, or only empty ones).
 * `answerSheets` may be the full list — it's filtered to this sheet's attempts here.
 */
export function questionSheetProgress(
  questionSheet: QuestionSheet,
  answerSheets: AnswerSheet[],
): QuestionSheetProgress {
  const attempts = answerSheets.filter(as => as.questionSheetId === questionSheet.id);
  if (attempts.some(as => isAnswerSheetComplete(questionSheet, as))) return "finished";
  if (attempts.some(as => as.entries.some(isEntryAnswered))) return "in-progress";
  return "not-started";
}

/** The sentinel filter value meaning "no filter applied" for the resource/learning-area dropdowns. */
export const ALL_FILTER = "all";

/** One `{ value, label }` choice for a filter dropdown. */
export interface FilterOption {
  value: string;
  label: string;
}

/**
 * Distinct resource (Textbook/Worksheet bookmark) filter options across the given question sheets,
 * with an "all" sentinel first. Sheets with no bookmark contribute nothing. Value = `bookmarkId`,
 * label = `bookmarkTitle`.
 */
export function resourceFilterOptions(sheets: QuestionSheet[]): FilterOption[] {
  const seen = new Map<string, string>();
  for (const s of sheets) {
    if (s.bookmarkId && !seen.has(s.bookmarkId)) {
      seen.set(s.bookmarkId, s.bookmarkTitle ?? s.bookmarkId);
    }
  }
  return [
    {
      value: ALL_FILTER,
      label: "All resources",
    },
    ...[...seen].map(([value, label]) => ({
      value,
      label,
    })),
  ];
}

/** One resource's worth of answer sheets: the bookmark id (null = no resource) and its sheets, ordered. */
export interface AnswerSheetResourceGroup {
  bookmarkId: string | null;
  answerSheets: AnswerSheet[];
}

/**
 * Group answer sheets by the resource (`bookmarkId`) of their parent question sheet — the same book
 * organization the question-sheets tab uses — preserving first-seen resource order and pushing the
 * "no resource" bucket (parent has no bookmark, or is missing from `parentById`) to the end. Within a
 * group, sheets order by their parent's position in the book ({@link compareSheetPosition}: TOC rank,
 * then page); attempts of the same question sheet keep their incoming order (createdAt desc).
 */
export function groupAnswerSheetsByResource(
  answerSheets: AnswerSheet[],
  parentById: Map<string, QuestionSheet>,
  tocIndex: Map<string, Map<string, number>>,
): AnswerSheetResourceGroup[] {
  const buckets = new Map<string | null, AnswerSheet[]>();
  for (const as of answerSheets) {
    const key = parentById.get(as.questionSheetId)?.bookmarkId ?? null;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(as);
    else buckets.set(key, [as]);
  }

  const groups: AnswerSheetResourceGroup[] = [];
  let noResource: AnswerSheetResourceGroup | null = null;
  for (const [bookmarkId, bucket] of buckets) {
    // A stable sort keeps same-parent attempts (tied on position) in their incoming order.
    const ordered = [...bucket].sort((a, b) => {
      const pa = parentById.get(a.questionSheetId);
      const pb = parentById.get(b.questionSheetId);
      return pa && pb ? compareSheetPosition(pa, pb, tocIndex) : 0;
    });
    const group = {
      bookmarkId,
      answerSheets: ordered,
    };
    if (bookmarkId === null) noResource = group;
    else groups.push(group);
  }
  if (noResource) groups.push(noResource);
  return groups;
}

/** True when a question sheet passes the resource filter (`ALL_FILTER` passes everything). */
export function matchesResource(qs: QuestionSheet | undefined, resource: string): boolean {
  return resource === ALL_FILTER || (qs?.bookmarkId ?? null) === resource;
}

/** True when a question sheet passes the Learning Area filter (`ALL_FILTER` passes everything). */
export function matchesLearningArea(qs: QuestionSheet | undefined, area: string): boolean {
  return area === ALL_FILTER || (qs?.learningAreas ?? []).includes(area as LearningArea);
}

/** True once an entry holds anything worth saving (an answer, a review verdict, or a correction field). */
export function isEntryTouched(e: AnswerSheetEntry): boolean {
  return e.value.trim().length > 0
    || e.correct != null
    || Boolean(e.correction?.trim())
    || Boolean(e.reasoning?.trim())
    || Boolean(e.intendedMeaning?.trim())
    || Boolean(e.actualMeaning?.trim())
    || (e.marks?.length ?? 0) > 0;
}

/** True when an entry carries any correction detail worth showing beyond the raw answer. */
export function hasCorrectionDetail(e: AnswerSheetEntry): boolean {
  return Boolean(e.correction || e.reasoning || e.intendedMeaning || e.actualMeaning);
}

/** True once a slot has been engaged with — an answer, a verdict, or a correction. */
export function isEntryAnswered(e: AnswerSheetEntry): boolean {
  return e.value.trim().length > 0 || e.correct != null || hasCorrectionDetail(e);
}

/** Persist an inline correction built from span marks + typed insertions for one slot. */
export type SaveCorrection = (
  slotId: string,
  result: { correction: string;
    marks: AnswerSheetEntry["marks"];
    reasoning: string | null; },
) => void;
