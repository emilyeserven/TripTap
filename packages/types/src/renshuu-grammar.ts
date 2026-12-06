/**
 * Linking a grammar point to its entry in renshuu.org's grammar dictionary.
 *
 * A point stores only Renshuu's numeric grammar id (`GrammarPoint.renshuuGrammarId`). People and
 * LLMs tend to have a link rather than a bare id, so every write path runs the value through
 * {@link parseRenshuuGrammarId}, which takes either; the page link is rebuilt from the id with
 * {@link renshuuGrammarUrl}. The grammar search (`GET /v1/grammar/search`) has no first-party docs,
 * so {@link readRenshuuGrammarSearch} reads it defensively, like `readRenshuuWordSearch`.
 */

import type { JlptLevel } from "./jlpt.js";

import { parseJlptLevel } from "./jlpt.js";

/** The public page for one Renshuu grammar entry. Renshuu adds a title slug, but the id alone works. */
export function renshuuGrammarUrl(id: string): string {
  return `https://www.renshuu.org/grammar/${encodeURIComponent(id)}/`;
}

/**
 * Renshuu's grammar id from what someone pasted: a bare id (`184`), a page link
 * (`https://www.renshuu.org/grammar/184/さえ~ば`) or the older link
 * (`https://renshuu.org/index.php?id=184&page=grammar/individual`). Null when it is none of those.
 */
export function parseRenshuuGrammarId(input: string): string | null {
  const value = input.trim();
  if (/^\d+$/.test(value)) return value;
  let url: URL;
  try {
    url = new URL(value);
  }
  catch {
    return null;
  }
  if (!/(^|\.)renshuu\.org$/i.test(url.hostname)) return null;
  const path = /^\/grammar\/(\d+)(\/|$)/.exec(url.pathname);
  if (path) return path[1];
  const id = url.searchParams.get("id");
  if (url.searchParams.get("page") === "grammar/individual" && id && /^\d+$/.test(id)) return id;
  return null;
}

/** One entry from Renshuu's grammar dictionary, as `GET /api/renshuu/grammar/search` returns it. */
export interface RenshuuGrammarEntry {
  /** Renshuu's grammar id: the value for a point's `renshuuGrammarId`. */
  id: string;
  /** The Japanese title, e.g. "さえ～ば". */
  titleJapanese: string | null;
  /** The English title, e.g. "if only". */
  titleEnglish: string | null;
  /** A short English meaning, when Renshuu gives one. */
  meaning: string | null;
  /** Renshuu's JLPT tag for the entry, when the answer carries one (see {@link readRenshuuJlpt}). */
  jlpt: JlptLevel | null;
  /** The entry's page on renshuu.org. */
  url: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A string field, or the English (then first) string of a `{ en: … }`-style object. */
function textOf(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (isRecord(value)) {
    const english = value.en ?? value.english;
    if (typeof english === "string" && english.trim()) return english.trim();
    const first = Object.values(value).find(v => typeof v === "string" && v.trim());
    return typeof first === "string" ? first.trim() : null;
  }
  return null;
}

function readEntry(raw: Record<string, unknown>): RenshuuGrammarEntry | null {
  const rawId = raw.id;
  const id = typeof rawId === "number" ? String(rawId) : typeof rawId === "string" ? rawId.trim() : "";
  if (!/^\d+$/.test(id)) return null;
  return {
    id,
    titleJapanese: textOf(raw.title_japanese),
    titleEnglish: textOf(raw.title_english),
    meaning: textOf(raw.meaning),
    jlpt: readRenshuuJlpt(raw),
    url: renshuuGrammarUrl(id),
  };
}

/**
 * Renshuu's JLPT tag on a grammar entry. Renshuu filters its grammar dictionary by JLPT level, but no
 * documentation says which field the API puts it in, so the likely ones are tried in turn: `jlpt`,
 * `jlpt_level`, `level`, then a `tags`/`markers` list holding one level. Null when none reads as
 * exactly one level.
 */
export function readRenshuuJlpt(raw: Record<string, unknown>): JlptLevel | null {
  for (const key of ["jlpt", "jlpt_level", "level"]) {
    const level = parseJlptLevel(raw[key]);
    if (level) return level;
  }
  for (const key of ["tags", "markers"]) {
    const list = raw[key];
    if (!Array.isArray(list)) continue;
    const levels = [...new Set(list.map(tag => parseJlptLevel(isRecord(tag) ? tag.name ?? tag.title : tag))
      .filter((level): level is JlptLevel => level !== null))];
    if (levels.length === 1) return levels[0];
  }
  return null;
}

/**
 * Read a `GET /v1/grammar/{id}` body: the entry itself, or the entry under `grammar` (an object, or a
 * one-item list). Null when no entry with a numeric id is there.
 */
export function readRenshuuGrammarEntry(body: unknown): RenshuuGrammarEntry | null {
  if (!isRecord(body)) return null;
  const nested = Array.isArray(body.grammar) ? body.grammar[0] : body.grammar;
  if (isRecord(nested)) return readEntry(nested);
  return readEntry(body);
}

/**
 * Read a `GET /v1/grammar/search` body. The list is looked for under `grammar`, then under any
 * top-level array of objects; entries without a numeric id are skipped. Null when the body isn't
 * recognisable at all, so a caller can tell "Renshuu found nothing" from "couldn't read the answer".
 */
export function readRenshuuGrammarSearch(body: unknown): RenshuuGrammarEntry[] | null {
  if (!isRecord(body)) return Array.isArray(body) ? readList(body) : null;
  const list = Array.isArray(body.grammar)
    ? body.grammar
    : Object.values(body).find(v => Array.isArray(v) && v.every(isRecord));
  return Array.isArray(list) ? readList(list) : null;
}

function readList(list: unknown[]): RenshuuGrammarEntry[] {
  return list.filter(isRecord).flatMap((raw) => {
    const entry = readEntry(raw);
    return entry ? [entry] : [];
  });
}
