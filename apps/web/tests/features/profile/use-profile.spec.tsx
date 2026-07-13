import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProfileResponse } from '@arcatv/shared';

const profileApiMocks = vi.hoisted(() => ({
  getProfile: vi.fn<() => Promise<ProfileResponse>>(),
  updateProfile: vi.fn<(input: unknown) => Promise<ProfileResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/profile.api.js', () => profileApiMocks);

import { useProfile, useUpdateProfile } from '../../../src/features/profile/hooks/use-profile.js';

const sample: ProfileResponse = {
  displayName: 'Kevin Nicol',
  banner: null,
  followingCount: 1,
  followersCount: 2,
  commentCount: 3,
};

function wrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

describe('useProfile', () => {
  afterEach(() => vi.clearAllMocks());

  it('calls getProfile under the ["profile","me"] key', async () => {
    profileApiMocks.getProfile.mockResolvedValue(sample);
    const client = newClient();

    renderHook(() => useProfile(), { wrapper: wrapper(client) });

    await waitFor(() => expect(profileApiMocks.getProfile).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(client.getQueryCache().find({ queryKey: ['profile', 'me'] })).toBeDefined());
  });

  it('exposes the resolved profile', async () => {
    profileApiMocks.getProfile.mockResolvedValue(sample);

    const { result } = renderHook(() => useProfile(), { wrapper: wrapper(newClient()) });

    await waitFor(() => expect(result.current.data).toEqual(sample));
  });
});

describe('useUpdateProfile', () => {
  afterEach(() => vi.clearAllMocks());

  it('primes the profile cache with the updated profile on success', async () => {
    const updated: ProfileResponse = { ...sample, displayName: 'Renamed' };
    profileApiMocks.updateProfile.mockResolvedValue(updated);
    const client = newClient();

    const { result } = renderHook(() => useUpdateProfile(), { wrapper: wrapper(client) });
    result.current.mutate({ displayName: 'Renamed' });

    await waitFor(() => expect(client.getQueryData(['profile', 'me'])).toEqual(updated));
  });
});
