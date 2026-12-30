import { ListsErrorCode } from '@arcatv/shared';

/**
 * Domain error vocabulary for the `lists` module — mirrors
 * apps/api/src/tracking/domain/errors.ts / apps/api/src/favorites/domain/errors.ts
 * trait for trait: each class carries a stable, machine-readable `code` and
 * an explicit `this.name`. Every `*_NOT_FOUND` error's constructor never
 * takes caller-supplied input (anti-enumeration, OWASP A01 / ADR-0009): a 404
 * for "not found" and a 404 for "belongs to someone else" (INCLUDING the
 * "crossed" case — an itemId that belongs to a DIFFERENT list of the SAME
 * caller's) must be indistinguishable, both in status code AND in body shape.
 */

export class ListNotFoundError extends Error {
  readonly code = ListsErrorCode.LIST_NOT_FOUND;

  constructor() {
    super('No list was found.');
    this.name = 'ListNotFoundError';
  }
}

/**
 * Thrown when an itemId doesn't belong to the list named in the URL —
 * whether it never existed, was removed, OR belongs to a DIFFERENT list
 * (even one owned by the same caller: /lists/A/items/:itemId where :itemId
 * is actually in list B).
 */
export class ListItemNotFoundError extends Error {
  readonly code = ListsErrorCode.LIST_ITEM_NOT_FOUND;

  constructor() {
    super('No list item was found.');
    this.name = 'ListItemNotFoundError';
  }
}

/**
 * Thrown by `CreateListUseCase`/`RenameListUseCase` when the caller already
 * has another list whose name matches CASE-INSENSITIVELY. Unlike the
 * `*_NOT_FOUND` errors above, this is a genuine 409 (not an
 * anti-enumeration concern — it's the caller's OWN existing resource).
 */
export class DuplicateListNameError extends Error {
  readonly code = ListsErrorCode.DUPLICATE_LIST_NAME;

  constructor() {
    super('A list with this name already exists.');
    this.name = 'DuplicateListNameError';
  }
}

/**
 * Mirrors TrackingMediaNotFoundError/FavoriteMediaNotFoundError at this
 * module's own boundary — thrown by `AddListItemUseCase`.
 */
export class ListMediaNotFoundError extends Error {
  readonly code = ListsErrorCode.MEDIA_NOT_FOUND;

  constructor() {
    super('No matching title was found.');
    this.name = 'ListMediaNotFoundError';
  }
}

export class ListProviderUnavailableError extends Error {
  readonly code = ListsErrorCode.TMDB_UNAVAILABLE;

  constructor(readonly retryable: boolean) {
    super('The TMDB provider is currently unavailable.');
    this.name = 'ListProviderUnavailableError';
  }
}

export class ListSeasonTargetError extends Error {
  readonly code = ListsErrorCode.LIST_SEASON_REQUIRES_SHOW;

  constructor() {
    super('A season can only be added for a series.');
    this.name = 'ListSeasonTargetError';
  }
}

/**
 * Thrown by `ReorderListItemsUseCase` when `orderedItemIds` does not contain
 * EXACTLY the list's current item ids once each (a missing item, or a
 * duplicate id) — mapped to 400, NOT 404 (contrast with an itemId that is
 * simply foreign to the list, which is `ListItemNotFoundError`/404).
 *
 * `code` is intentionally a module-local literal, NOT added to packages/
 * shared's `ListsErrorCode` — mirrors `TrackedItemInvariantViolationError`'s
 * precedent (tracking/domain/errors.ts) of a module-local code for a narrow,
 * non-primary error path.
 */
export class ListReorderInvalidError extends Error {
  readonly code = 'LIST_REORDER_INVALID';

  constructor() {
    super('orderedItemIds must be exactly a permutation of the list\'s current items.');
    this.name = 'ListReorderInvalidError';
  }
}

/**
 * Thrown by `PrismaListsRepository.findExistingListItem` (the ADR-0010
 * "catch P2002" idempotence fallback) when a `CreateListItemInput` has
 * NEITHER `showId` NOR `movieId` set — the DB CHECK constraint on
 * `list_items` (prisma/schema.prisma) makes this unreachable in practice, so
 * this signals corrupted/invariant-violating input rather than a legitimate
 * "not found". `code` is intentionally a module-local literal, NOT added to
 * packages/shared's `ListsErrorCode` — mirrors
 * `TrackedItemInvariantViolationError`'s precedent (tracking/domain/errors.ts)
 * of a module-local code for a narrow, non-primary error path. Replaces a
 * silent `input.movieId ?? ''` fallback (which would have looked up a list
 * item by an empty-string movieId, surfacing as an opaque `findUniqueOrThrow`
 * P2025 -> 500) with an explicit, named failure.
 */
export class ListItemInvariantViolationError extends Error {
  readonly code = 'LIST_ITEM_INVARIANT_VIOLATION';

  constructor() {
    super('ListItem must target exactly one film, series, or season.');
    this.name = 'ListItemInvariantViolationError';
  }
}
