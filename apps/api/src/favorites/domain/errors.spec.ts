import { describe, expect, it } from '@jest/globals';

import {
  FavoriteInvariantViolationError,
  FavoriteMediaNotFoundError,
  FavoriteNotFoundError,
  FavoriteProviderUnavailableError,
} from './errors.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Domain error vocabulary for the `favorites` module — mirrors
 * apps/api/src/tracking/domain/errors.ts trait for trait: each class carries
 * a stable, machine-readable `code` matching packages/shared's
 * `FavoritesErrorCode`, and an explicit `this.name`. Constructors never take
 * caller-supplied input (anti-enumeration, OWASP A01 / ADR-0009): a 404 for
 * "not found" and a 404 for "belongs to someone else" must be
 * indistinguishable to the caller, both in status code AND in body shape
 * (apps/api/test/favorites-isolation.e2e-spec.ts locks this in end-to-end).
 *
 * Expected contract for the (not-yet-written) production module
 * (apps/api/src/favorites/domain/errors.ts):
 *
 *   class FavoriteNotFoundError extends Error {
 *     readonly code: 'FAVORITE_NOT_FOUND';
 *   }
 *
 *   // Thrown by AddFavoriteUseCase when the underlying catalog sync
 *   // (GetOrSyncShowUseCase / GetMovieDetailsUseCase) reports
 *   // `{ status: 'not_found' }` — favorites' own vocabulary for that
 *   // outcome, kept distinct from catalog's own MediaNotFoundError so
 *   // favorites' domain layer never imports catalog's domain error classes
 *   // (clean-architecture module boundary — same rule tracking follows with
 *   // its own TrackingMediaNotFoundError).
 *   class FavoriteMediaNotFoundError extends Error {
 *     readonly code: 'MEDIA_NOT_FOUND';
 *   }
 *
 *   class FavoriteProviderUnavailableError extends Error {
 *     readonly code: 'TMDB_UNAVAILABLE';
 *     constructor(retryable: boolean);
 *     readonly retryable: boolean;
 *   }
 * ============================================================================
 */

describe('favorites domain errors', () => {
  describe('FavoriteNotFoundError', () => {
    it('should be an instance of Error carrying the FAVORITE_NOT_FOUND code', () => {
      const error = new FavoriteNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('FAVORITE_NOT_FOUND');
    });

    it('should have a non-empty, generic message', () => {
      expect(new FavoriteNotFoundError().message.length).toBeGreaterThan(0);
    });

    it('should produce byte-for-byte identical errors regardless of which favoriteId was looked up (no id reflected back — anti-enumeration)', () => {
      const first = new FavoriteNotFoundError();
      const second = new FavoriteNotFoundError();

      expect(first.message).toBe(second.message);
    });

    it('should set this.name explicitly to "FavoriteNotFoundError"', () => {
      expect(new FavoriteNotFoundError().name).toBe('FavoriteNotFoundError');
    });

    it('should not accept or reflect any constructor argument (anti-enumeration by construction)', () => {
      expect(FavoriteNotFoundError).toHaveLength(0);
    });
  });

  describe('FavoriteMediaNotFoundError', () => {
    it('should carry the MEDIA_NOT_FOUND code (mirrors CatalogErrorCode.MEDIA_NOT_FOUND at this module boundary)', () => {
      expect(new FavoriteMediaNotFoundError().code).toBe('MEDIA_NOT_FOUND');
    });

    it('should be an instance of Error with a non-empty message', () => {
      const error = new FavoriteMediaNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.message.length).toBeGreaterThan(0);
    });

    it('should set this.name explicitly to "FavoriteMediaNotFoundError"', () => {
      expect(new FavoriteMediaNotFoundError().name).toBe('FavoriteMediaNotFoundError');
    });
  });

  describe('FavoriteProviderUnavailableError', () => {
    it('should carry the TMDB_UNAVAILABLE code', () => {
      expect(new FavoriteProviderUnavailableError(true).code).toBe('TMDB_UNAVAILABLE');
    });

    it('should expose retryable=true when constructed for a transient failure', () => {
      expect(new FavoriteProviderUnavailableError(true).retryable).toBe(true);
    });

    it('should expose retryable=false when constructed for a non-retryable failure', () => {
      expect(new FavoriteProviderUnavailableError(false).retryable).toBe(false);
    });

    it('should be an instance of Error with a non-empty message', () => {
      const error = new FavoriteProviderUnavailableError(true);

      expect(error).toBeInstanceOf(Error);
      expect(error.message.length).toBeGreaterThan(0);
    });

    it('should set this.name explicitly to "FavoriteProviderUnavailableError"', () => {
      expect(new FavoriteProviderUnavailableError(false).name).toBe('FavoriteProviderUnavailableError');
    });
  });

  describe('FavoriteInvariantViolationError', () => {
    it('should carry the FAVORITE_INVARIANT_VIOLATION code', () => {
      expect(new FavoriteInvariantViolationError().code).toBe('FAVORITE_INVARIANT_VIOLATION');
    });

    it('should be an instance of Error with a non-empty message', () => {
      const error = new FavoriteInvariantViolationError();

      expect(error).toBeInstanceOf(Error);
      expect(error.message.length).toBeGreaterThan(0);
    });

    it('should set this.name explicitly to "FavoriteInvariantViolationError"', () => {
      expect(new FavoriteInvariantViolationError().name).toBe('FavoriteInvariantViolationError');
    });
  });
});
