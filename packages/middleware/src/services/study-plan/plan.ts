import type {
  CommitStudyPlanInput,
  UpdateStudyPlanItemInput,
} from "@sentence-bank/types";

import { commitPlan, planPool, updatePlanItem } from "@sentence-bank/types";

import { getStartSettings, updateStartSettings } from "@/services/settings";
import { gatherStudyInput, getDailyStudyOptions } from '@/services/study-plan';
import type { DailyOptionsQuery, DailyStudyResponse } from '@/services/study-plan';

/**
 * Plan writes for the LLM: commit chosen options to today's plan, tick or defer one item. The rules
 * are the pure `commitPlan` / `updatePlanItem` (`types/src/study-plan-writes.ts`); this loads the
 * stored Today state, applies them, saves through the same settings the Today page writes, and
 * returns the refreshed day. They throw `StudyPlanError` (400/404) for the route to map.
 */

/** Commit option ids (from the latest daily-options) to today's plan. */
export async function commitStudyPlan(query: DailyOptionsQuery, body: CommitStudyPlanInput): Promise<DailyStudyResponse> {
  const {
    input,
  } = await gatherStudyInput(query);
  const pool = planPool(input, body.exclusions);
  const {
    patch,
  } = commitPlan(input.startSettings, pool, body, input.date);
  await updateStartSettings(patch);
  return getDailyStudyOptions(query);
}

/** Tick or defer one item of today's plan, a daily task, a scheduled task or a carried-over item. */
export async function updateStudyPlanItem(
  query: DailyOptionsQuery & { date: string },
  id: string,
  body: UpdateStudyPlanItemInput,
): Promise<DailyStudyResponse> {
  const patch = updatePlanItem(await getStartSettings(), id, body, query.date);
  await updateStartSettings(patch);
  return getDailyStudyOptions(query);
}
