import { describe, expect, it } from '@jest/globals';

import {
  DuplicateListNameError,
  ListItemInvariantViolationError,
  ListItemNotFoundError,
  ListMediaNotFoundError,
  ListNotFoundError,
  ListProviderUnavailableError,
  ListReorderInvalidError,
} from './errors.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Domain error vocabulary for the `lists` module — mirrors
 * apps/api/src/tracking/domain/errors.ts / apps/api/src/favorites/domain/errors.ts
 * trait for trait: each class carries a stable, machine-readable `code` and
 * an explicit `this.name`. Every `*_NOT_FOUND` error's constructor never
 * takes caller-supplied input (anti-enumeration, OWASP A01 / ADR-0009): a 404
 * for "not found" and a 404 for "belongs to someone else" (INCLUDING the
 * "crossed" case — an itemId that belongs to a DIFFERENT list of the SAME
 * caller's) must be indistinguishable, both in status code AND in body shape
 * (apps/api/test/lists-isolation.e2e-spec.ts locks this in end-to-end).
 *
 * Expected contract for the (not-yet-written) production module
 * (apps/api/src/lists/domain/errors.ts):
 *
 *   class ListNotFoundError extends Error { readonly code: 'LIST_NOT_FOUND'; }
 *
 *   // Thrown when an itemId doesn't belong to the list named in the URL —
 *   // whether it never existed, was removed, OR belongs to a DIFFERENT list
 *   // (even one owned by the same caller: /lists/A/items/:itemId where
 *   // :itemId is actually in list B). See assert-owned-list-item.spec.ts.
 *   class ListItemNotFoundError extends Error { readonly code: 'LIST_ITEM_NOT_FOUND'; }
 *
 *   // Thrown by CreateListUseCase/RenameListUseCase when the caller already
 *   // has another list whose name matches CASE-INSENSITIVELY. Unlike the
 *   // *_NOT_FOUND errors above, this is a genuine 409 (not an
 *   // anti-enumeration concern — it's the caller's OWN existing resource).
 *   class DuplicateListNameError extends Error { readonly code: 'DUPLICATE_LIST_NAME'; }
 *
 *   // Mirrors TrackingMediaNotFoundError/FavoriteMediaNotFoundError at this
 *   // module's own boundary — thrown by AddListItemUseCase.
 *   class ListMediaNotFoundError extends Error { readonly code: 'MEDIA_NOT_FOUND'; }
 *
 *   class ListProviderUnavailableError extends Error {
 *     readonly code: 'TMDB_UNAVAILABLE';
 *     constructor(retryable: boolean);
 *     readonly retryable: boolean;
 *   }
 *
 *   // Thrown by ReorderListItemsUseCase when `orderedItemIds` does not
 *   // contain EXACTLY the list's current item ids once each (a missing
 *   // item, or a duplicate id) — mapped to 400, NOT 404 (contrast with an
 *   // itemId that is simply foreign to the list, which is
 *   // ListItemNotFoundError/404 — see reorder-list-items.use-case.spec.ts).
 *   // `code` is intentionally a module-local literal, NOT added to
 *   // packages/shared's `ListsErrorCode` — mirrors
 *   // TrackedItemInvariantViolationError's precedent (tracking/domain/errors.ts)
 *   // of a module-local code for a narrow, non-primary error path.
 *   class ListReorderInvalidError extends Error { readonly code: 'LIST_REORDER_INVALID'; }
 * ============================================================================
 */

describe('lists domain errors', () => {
  describe('ListNotFoundError', () => {
    it('should be an instance of Error carrying the LIST_NOT_FOUND code', () => {
      const error = new ListNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('LIST_NOT_FOUND');
    });

    it('should produce byte-for-byte identical errors regardless of which listId was looked up (anti-enumeration)', () => {
      expect(new ListNotFoundError().message).toBe(new ListNotFoundError().message);
    });

    it('should set this.name explicitly to "ListNotFoundError"', () => {
      expect(new ListNotFoundError().name).toBe('ListNotFoundError');
    });
  });

  describe('ListItemNotFoundError', () => {
    it('should be an instance of Error carrying the LIST_ITEM_NOT_FOUND code', () => {
      const error = new ListItemNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('LIST_ITEM_NOT_FOUND');
    });

    it('should produce byte-for-byte identical errors whether the item never existed, was removed, or belongs to a DIFFERENT list (the "crossed" case)', () => {
      const neverExisted = new ListItemNotFoundError();
      const crossedList = new ListItemNotFoundError();

      expect(neverExisted.message).toBe(crossedList.message);
    });

    it('should set this.name explicitly to "ListItemNotFoundError"', () => {
      expect(new ListItemNotFoundError().name).toBe('ListItemNotFoundError');
    });
  });

  describe('DuplicateListNameError', () => {
    it('should be an instance of Error carrying the DUPLICATE_LIST_NAME code', () => {
      const error = new DuplicateListNameError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('DUPLICATE_LIST_NAME');
    });

    it('should have a non-empty message', () => {
      expect(new DuplicateListNameError().message.length).toBeGreaterThan(0);
    });

    it('should set this.name explicitly to "DuplicateListNameError"', () => {
      expect(new DuplicateListNameError().name).toBe('DuplicateListNameError');
    });
  });

  describe('ListMediaNotFoundError', () => {
    it('should carry the MEDIA_NOT_FOUND code', () => {
      expect(new ListMediaNotFoundError().code).toBe('MEDIA_NOT_FOUND');
    });

    it('should set this.name explicitly to "ListMediaNotFoundError"', () => {
      expect(new ListMediaNotFoundError().name).toBe('ListMediaNotFoundError');
    });
  });

  describe('ListProviderUnavailableError', () => {
    it('should carry the TMDB_UNAVAILABLE code and propagate retryable', () => {
      expect(new ListProviderUnavailableError(true)).toMatchObject({ code: 'TMDB_UNAVAILABLE', retryable: true });
      expect(new ListProviderUnavailableError(false).retryable).toBe(false);
    });

    it('should set this.name explicitly to "ListProviderUnavailableError"', () => {
      expect(new ListProviderUnavailableError(true).name).toBe('ListProviderUnavailableError');
    });
  });

  describe('ListReorderInvalidError', () => {
    it('should be an instance of Error carrying the LIST_REORDER_INVALID code', () => {
      const error = new ListReorderInvalidError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('LIST_REORDER_INVALID');
    });

    it('should set this.name explicitly to "ListReorderInvalidError"', () => {
      expect(new ListReorderInvalidError().name).toBe('ListReorderInvalidError');
    });
  });

  describe('ListItemInvariantViolationError', () => {
    it('should be an instance of Error carrying the LIST_ITEM_INVARIANT_VIOLATION code', () => {
      const error = new ListItemInvariantViolationError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('LIST_ITEM_INVARIANT_VIOLATION');
    });

    it('should set this.name explicitly to "ListItemInvariantViolationError"', () => {
      expect(new ListItemInvariantViolationError().name).toBe('ListItemInvariantViolationError');
    });
  });
});
