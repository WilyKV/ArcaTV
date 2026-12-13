import { describe, expect, it, jest } from '@jest/globals';

import { ItunesAudioProvider, type ItunesFetchFn } from './itunes-audio-provider.js';

function okResponse(body: unknown): Awaited<ReturnType<ItunesFetchFn>> {
  return { ok: true, status: 200, json: () => Promise.resolve(body) };
}

describe('ItunesAudioProvider', () => {
  it('builds an anti-SSRF search URL from the configured base and an encoded term', async () => {
    const fetchFn = jest.fn<ItunesFetchFn>().mockResolvedValue(okResponse({ results: [] }));
    const provider = new ItunesAudioProvider({ apiBaseUrl: 'https://itunes.apple.com', fetchFn });

    await provider.search({ title: 'Breaking Bad', mediaType: 'show' });

    const url = new URL(fetchFn.mock.calls[0]![0]);
    expect(url.origin).toBe('https://itunes.apple.com');
    expect(url.pathname).toBe('/search');
    expect(url.searchParams.get('term')).toBe('Breaking Bad soundtrack');
    expect(url.searchParams.get('media')).toBe('music');
    expect(url.searchParams.get('entity')).toBe('song');
  });

  it('returns the first result carrying a usable https preview', async () => {
    const fetchFn = jest.fn<ItunesFetchFn>().mockResolvedValue(
      okResponse({
        results: [
          { previewUrl: null, trackName: 'No preview', artistName: 'X' },
          { previewUrl: 'http://insecure/clip.m4a', trackName: 'Insecure', artistName: 'Y' },
          { previewUrl: 'https://audio.example/clip.m4a', trackName: 'Theme', artistName: 'Composer' },
        ],
      }),
    );
    const provider = new ItunesAudioProvider({ apiBaseUrl: 'https://itunes.apple.com', fetchFn });

    const preview = await provider.search({ title: 'Fringe', mediaType: 'show' });
    expect(preview).toEqual({ previewUrl: 'https://audio.example/clip.m4a', trackName: 'Theme', artistName: 'Composer' });
  });

  it('returns null when no result has a usable preview', async () => {
    const fetchFn = jest.fn<ItunesFetchFn>().mockResolvedValue(okResponse({ results: [{ previewUrl: null }] }));
    const provider = new ItunesAudioProvider({ apiBaseUrl: 'https://itunes.apple.com', fetchFn });
    expect(await provider.search({ title: 'Obscure', mediaType: 'movie' })).toBeNull();
  });

  it('returns null on a non-2xx response instead of throwing', async () => {
    const fetchFn = jest.fn<ItunesFetchFn>().mockResolvedValue({ ok: false, status: 503, json: () => Promise.resolve({}) });
    const provider = new ItunesAudioProvider({ apiBaseUrl: 'https://itunes.apple.com', fetchFn });
    expect(await provider.search({ title: 'Anything', mediaType: 'movie' })).toBeNull();
  });

  it('returns null on a network/timeout failure instead of throwing', async () => {
    const fetchFn = jest.fn<ItunesFetchFn>().mockRejectedValue(new Error('ECONNRESET'));
    const provider = new ItunesAudioProvider({ apiBaseUrl: 'https://itunes.apple.com', fetchFn });
    expect(await provider.search({ title: 'Anything', mediaType: 'show' })).toBeNull();
  });
});
