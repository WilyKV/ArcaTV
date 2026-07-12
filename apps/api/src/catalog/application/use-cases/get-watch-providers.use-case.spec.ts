import { describe, expect, it, jest } from '@jest/globals';

import { MediaNotFoundError, TmdbUnavailableError } from '../../domain/errors.js';
import {
  GetWatchProvidersUseCase,
  type GetWatchProvidersTmdbProviderPort,
} from './get-watch-providers.use-case.js';

/**
 * RED phase — get-watch-providers.use-case.ts does not exist yet (E5
 * tranche 1, "Où regarder"). This entire file fails with a module-resolution
 * error today ("Cannot find module './get-watch-providers.use-case.js'"),
 * exactly like every other brand-new use-case spec in this repo preceding
 * its production file — this is the intended RED signal, not a bug in this
 * spec.
 *
 * Required shape (mirrors GetMovieDetailsUseCase's direct-provider-call +
 * catch pattern, get-movie-details.use-case.ts — deliberately NOT the
 * sync-then-read pattern of GetShowAggregateUseCase/GetMovieAggregateUseCase,
 * since watch-providers has no DB caching/sync step to orchestrate:
 * availability changes far too often, and far too cheaply from TMDB's side,
 * for a cache row to be worth it):
 *
 *   export interface GetWatchProvidersTmdbProviderPort {
 *     fetchWatchProviders(query: {
 *       mediaType: CatalogMediaType; tmdbId: number; region: string;
 *     }): Promise<WatchProvidersResponse>; // @bingelog/shared, not yet added
 *   }
 *
 *   export interface GetWatchProvidersUseCaseDeps {
 *     tmdbProvider: GetWatchProvidersTmdbProviderPort;
 *   }
 *
 *   export type GetWatchProvidersResult =
 *     | { status: 'ok'; data: WatchProvidersResponse }
 *     | { status: 'not_found' }
 *     | { status: 'provider_error'; retryable: boolean };
 *
 *   export class GetWatchProvidersUseCase {
 *     constructor(private readonly deps: GetWatchProvidersUseCaseDeps) {}
 *
 *     async execute(query: {
 *       mediaType: CatalogMediaType; tmdbId: number; region?: string;
 *     }): Promise<GetWatchProvidersResult> {
 *       const region = query.region ?? 'FR';
 *       try {
 *         const data = await this.deps.tmdbProvider.fetchWatchProviders({
 *           mediaType: query.mediaType, tmdbId: query.tmdbId, region,
 *         });
 *         return { status: 'ok', data };
 *       } catch (error) {
 *         return this.toProviderFailureResult(error);
 *       }
 *     }
 *
 *     private toProviderFailureResult(error: unknown): GetWatchProvidersResult {
 *       if (error instanceof MediaNotFoundError) return { status: 'not_found' };
 *       if (error instanceof TmdbUnavailableError) {
 *         return { status: 'provider_error', retryable: error.retryable };
 *       }
 *       throw error;
 *     }
 *   }
 *
 * Mapping (snake_case TMDB → camelCase, region selection, display_priority
 * sort, region-absent fallback) belongs entirely to the TMDB provider port
 * adapter / TmdbHttpClient.getWatchProviders (see
 * tmdb-http-client.spec.ts) — this use-case only orchestrates the default
 * region and the error→status-union translation, never reshaping `data`
 * itself (see the "mapping fully delegated to the port" test below).
 */

interface FakeWatchProvidersResponse {
  region: string;
  link: string | null;
  flatrate: Array<{ providerId: number; name: string; logoPath: string | null }>;
  rent: Array<{ providerId: number; name: string; logoPath: string | null }>;
  buy: Array<{ providerId: number; name: string; logoPath: string | null }>;
}

function buildProviderPort(
  overrides: Partial<{
    fetchWatchProviders: jest.Mock<GetWatchProvidersTmdbProviderPort['fetchWatchProviders']>;
  }> = {},
) {
  const fetchWatchProviders =
    overrides.fetchWatchProviders ?? jest.fn<GetWatchProvidersTmdbProviderPort['fetchWatchProviders']>();
  return { tmdbProvider: { fetchWatchProviders }, fetchWatchProviders };
}

const FAKE_RESPONSE: FakeWatchProvidersResponse = {
  region: 'FR',
  link: 'https://www.themoviedb.org/tv/1399-game-of-thrones/watch?locale=FR',
  flatrate: [{ providerId: 8, name: 'Netflix', logoPath: '/netflix.jpg' }],
  rent: [],
  buy: [],
};

describe('GetWatchProvidersUseCase', () => {
  it('should default the region to "FR" when none is provided', async () => {
    const { tmdbProvider, fetchWatchProviders } = buildProviderPort({
      fetchWatchProviders: jest.fn<GetWatchProvidersTmdbProviderPort['fetchWatchProviders']>(() =>
        Promise.resolve(FAKE_RESPONSE),
      ),
    });
    const useCase = new GetWatchProvidersUseCase({ tmdbProvider });

    await useCase.execute({ mediaType: 'SHOW', tmdbId: 1399 });

    expect(fetchWatchProviders).toHaveBeenCalledWith({ mediaType: 'SHOW', tmdbId: 1399, region: 'FR' });
  });

  it('should pass an explicitly provided region straight through to the provider port', async () => {
    const { tmdbProvider, fetchWatchProviders } = buildProviderPort({
      fetchWatchProviders: jest.fn<GetWatchProvidersTmdbProviderPort['fetchWatchProviders']>(() =>
        Promise.resolve({ ...FAKE_RESPONSE, region: 'US' }),
      ),
    });
    const useCase = new GetWatchProvidersUseCase({ tmdbProvider });

    await useCase.execute({ mediaType: 'MOVIE', tmdbId: 438631, region: 'US' });

    expect(fetchWatchProviders).toHaveBeenCalledWith({ mediaType: 'MOVIE', tmdbId: 438631, region: 'US' });
  });

  it('should return {status: "ok", data} with the port\'s data unchanged (mapping fully delegated to the port)', async () => {
    const { tmdbProvider } = buildProviderPort({
      fetchWatchProviders: jest.fn<GetWatchProvidersTmdbProviderPort['fetchWatchProviders']>(() =>
        Promise.resolve(FAKE_RESPONSE),
      ),
    });
    const useCase = new GetWatchProvidersUseCase({ tmdbProvider });

    const result = await useCase.execute({ mediaType: 'SHOW', tmdbId: 1399, region: 'FR' });

    expect(result).toEqual({ status: 'ok', data: FAKE_RESPONSE });
  });

  it('should translate a thrown MediaNotFoundError into {status: "not_found"}', async () => {
    const { tmdbProvider } = buildProviderPort({
      fetchWatchProviders: jest.fn<GetWatchProvidersTmdbProviderPort['fetchWatchProviders']>(() =>
        Promise.reject(new MediaNotFoundError()),
      ),
    });
    const useCase = new GetWatchProvidersUseCase({ tmdbProvider });

    const result = await useCase.execute({ mediaType: 'SHOW', tmdbId: 99999999 });

    expect(result).toEqual({ status: 'not_found' });
  });

  it.each([true, false])(
    'should translate a thrown TmdbUnavailableError(retryable=%s) into {status: "provider_error", retryable: %s}',
    async (retryable) => {
      const { tmdbProvider } = buildProviderPort({
        fetchWatchProviders: jest.fn<GetWatchProvidersTmdbProviderPort['fetchWatchProviders']>(() =>
          Promise.reject(new TmdbUnavailableError(retryable)),
        ),
      });
      const useCase = new GetWatchProvidersUseCase({ tmdbProvider });

      const result = await useCase.execute({ mediaType: 'MOVIE', tmdbId: 438631 });

      expect(result).toEqual({ status: 'provider_error', retryable });
    },
  );
});
