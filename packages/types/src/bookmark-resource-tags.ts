/**
 * Pure predicates over a bookmark resource's tags and complexity: which learning areas, material types
 * and drill tags it carries (via the configured tag maps), and whether it sits inside a complexity
 * window. Shared so the API's daily-options ranker and the client's Collections filters agree.
 */

import type {
  BookmarkResource,
  ComplexityScale,
  DrillTag,
  DrillTagMap,
  LearningAreaTagMap,
  MaterialType,
  MaterialTypeTagMap,
} from "./index.js";
import type { LearningArea } from "./question-sheet.js";

import { LEARNING_AREAS } from "./question-sheet.js";

import { DRILL_TAGS, MATERIAL_TYPES } from "./index.js";

/** The learning areas a resource carries: the mapped areas whose tag is on the resource. */
export function resourceLearningAreas(tagIds: string[], map: LearningAreaTagMap): LearningArea[] {
  return LEARNING_AREAS.filter((area) => {
    const tag = map[area];
    return tag ? tagIds.includes(tag.id) : false;
  });
}

/** The material types a resource carries: the mapped types whose tag is on the resource. */
export function resourceMaterialTypes(tagIds: string[], map: MaterialTypeTagMap): MaterialType[] {
  return MATERIAL_TYPES.filter((type) => {
    const tag = map[type];
    return tag ? tagIds.includes(tag.id) : false;
  });
}

/** The drill tags a resource carries: the mapped drill tags whose tag is on the resource. */
export function resourceDrillTags(tagIds: string[], map: DrillTagMap): DrillTag[] {
  return DRILL_TAGS.filter((tag) => {
    const mapped = map[tag];
    return mapped ? tagIds.includes(mapped.id) : false;
  });
}

/**
 * True when a resource passes the complexity window `[selMin, selMax]`. A full-width window (the whole
 * scale) passes everything, including resources with no complexity set; any narrower window excludes
 * unset resources and keeps those whose band overlaps the window.
 */
export function matchesComplexity(
  r: BookmarkResource,
  selMin: number,
  selMax: number,
  scale: ComplexityScale | null,
): boolean {
  if (!scale) return true;
  const active = selMin > scale.min || selMax < scale.max;
  if (!active) return true;
  if (!r.complexity) return false;
  return r.complexity.min <= selMax && r.complexity.max >= selMin;
}
