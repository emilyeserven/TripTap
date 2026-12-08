import type { StudyApiLogRow } from "@/db/schema";
import type { StudyApiLogEntry } from "@sentence-bank/types";

import { and, desc, gte, like, lt } from "drizzle-orm";

import { db } from "@/db";
import { studyApiLog } from "@/db/schema";

/** How long call logs are kept. */
const RETENTION_DAYS = 30;

/**
 * Paths whose calls are logged: the study API, and the bookmark reading-state proxy the LLM uses to
 * mark sections done. The UI's own traffic to other routes is left out on purpose.
 */
const LOGGED_PATH =
  /^\/api\/(study\/(?!log(\/|$))|bookmarks\/[^/]+\/(reading|sections|progress|choices)(\/|$))/;

export function isLoggedStudyPath(path: string): boolean {
  return LOGGED_PATH.test(path);
}

/** A preview run (`?preview=true`, from the LLM log page) is a dry run and isn't logged. */
export function isPreviewQuery(query: string | undefined): boolean {
  return new URLSearchParams(query ?? "").get("preview") === "true";
}

/** Parse a response payload for storage: JSON when it is, else the raw text. */
export function parsePayload(payload: unknown): unknown {
  if (payload === undefined || payload === null || payload === "") return null;
  if (typeof payload !== "string") return payload;
  try {
    return JSON.parse(payload);
  } catch {
    return payload;
  }
}

export interface StudyLogInput {
  method: string;
  path: string;
  query: string | null;
  requestBody: unknown;
  responseBody: unknown;
  statusCode: number;
  durationMs: number;
}

/** Store one call and prune anything past retention. Never throws: logging must not break a call. */
export async function recordStudyCall(entry: StudyLogInput): Promise<void> {
  try {
    await db.insert(studyApiLog).values({
      ...entry,
      durationMs: Math.round(entry.durationMs),
    });
    await db
      .delete(studyApiLog)
      .where(lt(studyApiLog.createdAt, new Date(Date.now() - RETENTION_DAYS * 86_400_000)));
  } catch {
    // The database may be unavailable (tests, boot); the call itself already succeeded.
  }
}

function toEntry(row: StudyApiLogRow): StudyApiLogEntry {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    method: row.method,
    path: row.path,
    query: row.query,
    requestBody: row.requestBody,
    responseBody: row.responseBody,
    statusCode: row.statusCode,
    durationMs: row.durationMs,
  };
}

/** Newest first, optionally narrowed to paths starting with `pathPrefix` and/or calls since `since`. */
export async function listStudyCalls(filters: {
  pathPrefix?: string;
  since?: Date;
  limit: number;
}): Promise<StudyApiLogEntry[]> {
  const conditions = [
    filters.pathPrefix
      ? like(studyApiLog.path, `${filters.pathPrefix.replace(/[%_\\]/g, "\\$&")}%`)
      : undefined,
    filters.since ? gte(studyApiLog.createdAt, filters.since) : undefined,
  ].filter(c => c !== undefined);
  const rows = await db
    .select()
    .from(studyApiLog)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(studyApiLog.createdAt))
    .limit(filters.limit);
  return rows.map(toEntry);
}
