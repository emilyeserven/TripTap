/**
 * Wire types for the bookmarks app's focused reading-state endpoints (eeSimple Bookmarks #1489), as
 * TripTap proxies them under `/api/bookmarks/:id/…`. Each write touches only the rows it names —
 * unlike the upstream whole-bookmark PATCH, which replaces every sections/progress/choices value of a
 * type at once — and the proxy answers every write with the refreshed {@link BookmarkReadingState}.
 * A property may be addressed by id or slug (e.g. `content-status`).
 */

/** One section entry, flattened in list order. */
export interface BookmarkReadingSection {
  id: string;
  name: string;
  /** The sections property this entry belongs to. */
  propertyId: string;
  /** The tier-1 entry's id for a child; `null` for a tier-1 entry. */
  parentId: string | null;
  completed: boolean;
  startValue: string;
  endValue?: string;
  url?: string;
}

/** A bookmark's compact reading state (`GET /api/bookmarks/:id/reading`). */
export interface BookmarkReadingState {
  id: string;
  title: string;
  url: string | null;
  sections: BookmarkReadingSection[];
  /** First leaf not completed and not excluded from progress; null when everything is done. */
  nextUnread: BookmarkReadingSection | null;
  progress: {
    propertyId: string;
    propertySlug: string | null;
    propertyName: string;
    current: number;
    total: number;
    /** True when recomputed from an exhaustive sections list: mark sections instead of setting it. */
    derived: boolean;
  }[];
  /** Every choices value on the bookmark, plus Content Status even when unset. */
  choices: {
    propertyId: string;
    propertySlug: string | null;
    propertyName: string;
    values: string[];
    options: { value: string;
      label: string; }[];
  }[];
}

/** Body of `PATCH /api/bookmarks/:id/sections/:sectionId`. Completing a chapter completes its parts. */
export interface UpdateBookmarkSectionInput {
  completed?: boolean;
  isFavorite?: boolean;
}

/**
 * Body of `PATCH /api/bookmarks/:id/sections`: exactly one of `ids` or `upTo` ("everything through
 * this section"). `completed` defaults to true. All-or-nothing upstream.
 */
export interface UpdateBookmarkSectionsInput {
  ids?: string[];
  upTo?: string;
  completed?: boolean;
}

/** Body of `PUT /api/bookmarks/:id/progress/:property`. `total` defaults to the stored one. */
export interface SetBookmarkProgressInput {
  current: number;
  total?: number;
}

/** Body of `PUT /api/bookmarks/:id/choices/:property`. Option slugs or labels; `[]` clears. */
export interface SetBookmarkChoicesInput {
  values: string[];
}
