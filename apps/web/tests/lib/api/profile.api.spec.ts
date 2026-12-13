import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProfileResponse } from '@arcatv/shared';

import {
  followUser,
  getProfile,
  unfollowUser,
  updateProfile,
} from '../../../src/lib/api/endpoints/profile.api.js';
import { ApiError } from '../../../src/lib/api/errors.js';
import { tokenStore } from '../../../src/lib/auth/token-store.js';
import { emptyResponse, getRequestHeader, jsonResponse, mockFetch, problemResponse } from '../../helpers/fetch.js';

const sampleProfile: ProfileResponse = {
  displayName: 'Kevin Nicol',
  banner: { tmdbId: 1399, mediaType: 'show' },
  followingCount: 12,
  followersCount: 34,
  commentCount: 5,
};

describe('profile.api', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    tokenStore.clear();
  });

  describe('getProfile', () => {
    it('should call GET /profile/me with the bearer token', async () => {
      tokenStore.set('tok-1');
      const { callLogFor } = mockFetch({ 'GET /profile/me': jsonResponse(200, sampleProfile) });

      await getProfile();

      const [call] = callLogFor('GET /profile/me');
      expect(new URL(call!.url).pathname).toContain('/profile/me');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer tok-1');
    });

    it('should return the parsed profile', async () => {
      mockFetch({ 'GET /profile/me': jsonResponse(200, sampleProfile) });

      await expect(getProfile()).resolves.toEqual(sampleProfile);
    });

    it('should reject with a ZodError when a count is negative', async () => {
      mockFetch({ 'GET /profile/me': jsonResponse(200, { ...sampleProfile, followersCount: -1 }) });

      await expect(getProfile()).rejects.toMatchObject({ name: 'ZodError', issues: expect.any(Array) as unknown });
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({ 'GET /profile/me': problemResponse(500, { title: 'boom' }) });

      await expect(getProfile()).rejects.toBeInstanceOf(ApiError);
    });
  });

  describe('updateProfile', () => {
    it('should PATCH /profile/me with the body and return the parsed profile', async () => {
      const { callLogFor } = mockFetch({ 'PATCH /profile/me': jsonResponse(200, sampleProfile) });

      const result = await updateProfile({ displayName: 'New', banner: null });

      const [call] = callLogFor('PATCH /profile/me');
      expect(call!.init?.method).toBe('PATCH');
      expect(JSON.parse(call!.init?.body as string)).toEqual({ displayName: 'New', banner: null });
      expect(result).toEqual(sampleProfile);
    });
  });

  describe('followUser', () => {
    it('should POST /profile/follows/:userId', async () => {
      const { callLogFor } = mockFetch({ 'POST /profile/follows/u2': emptyResponse(204) });

      await followUser('u2');

      const [call] = callLogFor('POST /profile/follows/u2');
      expect(call).toBeDefined();
      expect(call!.init?.method).toBe('POST');
    });
  });

  describe('unfollowUser', () => {
    it('should DELETE /profile/follows/:userId', async () => {
      const { callLogFor } = mockFetch({ 'DELETE /profile/follows/u2': emptyResponse(204) });

      await unfollowUser('u2');

      const [call] = callLogFor('DELETE /profile/follows/u2');
      expect(call).toBeDefined();
      expect(call!.init?.method).toBe('DELETE');
    });
  });
});
