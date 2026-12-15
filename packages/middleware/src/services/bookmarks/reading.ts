import type {
  BookmarkReadingState,
  SetBookmarkChoicesInput,
  SetBookmarkProgressInput,
  UpdateBookmarkSectionInput,
  UpdateBookmarkSectionsInput,
} from "@sentence-bank/types";

import { apiUrl, resolveBookmarksConfig } from "@/services/bookmarks/config";
import { BookmarksUnavailableError } from "@/services/bookmarks/errors";

/**
 * Proxy for the bookmarks app's focused reading-state endpoints (eeSimple Bookmarks #1489): read a
 * bookmark's sections/progress/status, mark sections done, set progress, set Content Status. Each
 * upstream write touches only the rows it names, so there's no read-modify-write here. Every write
 * answers with the refreshed {@link BookmarkReadingState}, which is compact enough to hand an LLM.
 */

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * The bookmarks app refused the request (unknown bookmark/section/option, wrong property type). Its
 * message is specific — e.g. the valid Content Status options — so it is passed through with the
 * upstream status instead of being flattened into a 502.
 */
export class BookmarksRejectedError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "BookmarksRejectedError";
  }
}

/** One JSON call to the bookmarks host: 4xx → {@link BookmarksRejectedError}, else 502-style errors. */
async function callBookmarks<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { baseUrl } = await resolveBookmarksConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(apiUrl(baseUrl, path), {
      method,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(body !== undefined
          ? {
              "Content-Type": "application/json",
            }
          : {}),
      },
      ...(body !== undefined
        ? {
            body: JSON.stringify(body),
          }
        : {}),
    });
  } catch (err) {
    throw new BookmarksUnavailableError(
      `Bookmarks host unreachable: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    clearTimeout(timeout);
  }
  const payload = (await res.json().catch(() => null)) as { message?: unknown } | null;
  if (res.status >= 400 && res.status < 500) {
    const message =
      typeof payload?.message === "string"
        ? payload.message
        : `Bookmarks host returned ${res.status}`;
    throw new BookmarksRejectedError(message, res.status);
  }
  if (!res.ok || payload === null)
    throw new BookmarksUnavailableError(`Bookmarks host returned ${res.status}`);
  return payload as T;
}

const bookmarkPath = (id: string) => `/bookmarks/${encodeURIComponent(id)}`;

/** A bookmark's flattened sections, next unread section, progress and Content Status. */
export async function getBookmarkReadingState(id: string): Promise<BookmarkReadingState> {
  return callBookmarks<BookmarkReadingState>("GET", `${bookmarkPath(id)}/reading`);
}

/** `?propertyId=` for a section write, when the caller disambiguates between sections properties. */
function propertyQuery(propertyId?: string): string {
  return propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : "";
}

export async function updateBookmarkSection(
  id: string,
  sectionId: string,
  input: UpdateBookmarkSectionInput,
  propertyId?: string,
): Promise<BookmarkReadingState> {
  await callBookmarks(
    "PATCH",
    `${bookmarkPath(id)}/sections/${encodeURIComponent(sectionId)}${propertyQuery(propertyId)}`,
    input,
  );
  return getBookmarkReadingState(id);
}

export async function updateBookmarkSections(
  id: string,
  input: UpdateBookmarkSectionsInput,
  propertyId?: string,
): Promise<BookmarkReadingState> {
  await callBookmarks("PATCH", `${bookmarkPath(id)}/sections${propertyQuery(propertyId)}`, input);
  return getBookmarkReadingState(id);
}

export async function setBookmarkProgress(
  id: string,
  property: string,
  input: SetBookmarkProgressInput,
): Promise<BookmarkReadingState> {
  await callBookmarks("PUT", `${bookmarkPath(id)}/progress/${encodeURIComponent(property)}`, input);
  return getBookmarkReadingState(id);
}

export async function setBookmarkChoices(
  id: string,
  property: string,
  input: SetBookmarkChoicesInput,
): Promise<BookmarkReadingState> {
  await callBookmarks("PUT", `${bookmarkPath(id)}/choices/${encodeURIComponent(property)}`, input);
  return getBookmarkReadingState(id);
}
