import { describe, expect, it } from '@jest/globals';

import {
  EpisodeNotFoundError,
  TrackedItemNotFoundError,
  TrackingMediaNotFoundError,
  TrackingProviderUnavailableError,
} from './errors.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Domain error vocabulary for the `tracking` module — mirrors
 * apps/api/src/catalog/domain/errors.ts and apps/api/src/account/domain/errors.ts:
 * each class carries a stable, machine-readable `code` matching
 * packages/shared's `TrackingErrorCode`, and an explicit `this.name`.
 * Constructors never take caller-supplied input beyond an opaque id already
 * validated as belonging to no one in particular from the error message's
 * point of view — this is the anti-enumeration guard (OWASP A01): a 404 for
 * "not found" and a 404 for "belongs to someone else" must be
 * indistinguishable to the caller, both in status code AND in body shape
 * (apps/api/test/tracking-isolation.e2e-spec.ts locks this in end-to-end).
 *
 * Expected contract for the (not-yet-written) production module
 * (apps/api/src/tracking/domain/errors.ts):
 *
 *   class TrackedItemNotFoundError extends Error {
 *     readonly code: 'TRACKED_ITEM_NOT_FOUND';
 *   }
 *
 *   class EpisodeNotFoundError extends Error {
 *     readonly code: 'EPISODE_NOT_FOUND';
 *   }
 *
 *   // Thrown by CreateTrackedItemUseCase when the underlying catalog sync
 *   // (GetOrSyncShowUseCase / GetMovieDetailsUseCase) reports
 *   // `{ status: 'not_found' }` — tracking's own vocabulary for that
 *   // outcome, kept distinct from catalog's own MediaNotFoundError so
 *   // tracking's domain layer never imports catalog's domain error classes
 *   // (clean-architecture module boundary).
 *   class TrackingMediaNotFoundError extends Error {
 *     readonly code: 'MEDIA_NOT_FOUND';
 *   }
 *
 *   class TrackingProviderUnavailableError extends Error {
 *     readonly code: 'TMDB_UNAVAILABLE';
 *     constructor(retryable: boolean);
 *     readonly retryable: boolean;
 *   }
 * ============================================================================
 */

describe('tracking domain errors', () => {
  describe('TrackedItemNotFoundError', () => {
    it('should be an instance of Error carrying the TRACKED_ITEM_NOT_FOUND code', () => {
      const error = new TrackedItemNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('TRACKED_ITEM_NOT_FOUND');
    });

    it('should have a non-empty, generic message', () => {
      expect(new TrackedItemNotFoundError().message.length).toBeGreaterThan(0);
    });

    it('should produce byte-for-byte identical errors regardless of which trackedItemId was looked up (no id reflected back — anti-enumeration)', () => {
      const first = new TrackedItemNotFoundError();
      const second = new TrackedItemNotFoundError();

      expect(first.message).toBe(second.message);
    });

    it('should set this.name explicitly to "TrackedItemNotFoundError"', () => {
      expect(new TrackedItemNotFoundError().name).toBe('TrackedItemNotFoundError');
    });
  });

  describe('EpisodeNotFoundError', () => {
    it('should be an instance of Error carrying the EPISODE_NOT_FOUND code', () => {
      const error = new EpisodeNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('EPISODE_NOT_FOUND');
    });

    it('should produce byte-for-byte identical errors regardless of which episodeId was looked up', () => {
      expect(new EpisodeNotFoundError().message).toBe(new EpisodeNotFoundError().message);
    });

    it('should set this.name explicitly to "EpisodeNotFoundError"', () => {
      expect(new EpisodeNotFoundError().name).toBe('EpisodeNotFoundError');
    });
  });

  describe('TrackingMediaNotFoundError', () => {
    it('should carry the MEDIA_NOT_FOUND code (mirrors CatalogErrorCode.MEDIA_NOT_FOUND at this module boundary)', () => {
      expect(new TrackingMediaNotFoundError().code).toBe('MEDIA_NOT_FOUND');
    });

    it('should be an instance of Error with a non-empty message', () => {
      const error = new TrackingMediaNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.message.length).toBeGreaterThan(0);
    });

    it('should set this.name explicitly to "TrackingMediaNotFoundError"', () => {
      expect(new TrackingMediaNotFoundError().name).toBe('TrackingMediaNotFoundError');
    });
  });

  describe('TrackingProviderUnavailableError', () => {
    it('should carry the TMDB_UNAVAILABLE code', () => {
      expect(new TrackingProviderUnavailableError(true).code).toBe('TMDB_UNAVAILABLE');
    });

    it('should expose retryable=true when constructed for a transient failure', () => {
      expect(new TrackingProviderUnavailableError(true).retryable).toBe(true);
    });

    it('should expose retryable=false when constructed for a non-retryable failure', () => {
      expect(new TrackingProviderUnavailableError(false).retryable).toBe(false);
    });

    it('should be an instance of Error with a non-empty message', () => {
      const error = new TrackingProviderUnavailableError(true);

      expect(error).toBeInstanceOf(Error);
      expect(error.message.length).toBeGreaterThan(0);
    });
  });
});
