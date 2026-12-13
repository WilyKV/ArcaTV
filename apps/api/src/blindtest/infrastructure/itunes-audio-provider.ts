import type {
  AudioPreview,
  AudioPreviewProviderPort,
  AudioPreviewQueryInput,
} from '../application/ports/audio-preview-provider.port.js';

/**
 * iTunes Search API adapter (no API key required) resolving a ~30s soundtrack
 * preview for a title. Anti-SSRF: the request URL is ALWAYS built from the
 * configured `apiBaseUrl` — never from caller input — and the untrusted title
 * only ever travels as an encoded `term` query value (URLSearchParams), never
 * as part of the path/host. The request is time-bounded; ANY failure (non-2xx,
 * timeout, network, malformed body) resolves to `null` so the blind test simply
 * falls back to the poster rather than surfacing an error — audio is a
 * best-effort enhancement.
 *
 * Preview matching is intentionally simple: search "<title> soundtrack" and take
 * the first result that carries a usable https preview. It won't always find the
 * exact theme (especially for recent/foreign titles), which is precisely why a
 * miss is a graceful, non-error outcome.
 */
export interface ItunesFetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type ItunesFetchFn = (url: string, init?: { signal?: AbortSignal }) => Promise<ItunesFetchResponse>;

export interface ItunesAudioProviderConfig {
  apiBaseUrl: string;
  fetchFn?: ItunesFetchFn;
  requestTimeoutMs?: number;
  searchLimit?: number;
}

interface ItunesResult {
  previewUrl?: string | null;
  trackName?: string | null;
  artistName?: string | null;
}

interface ItunesResponse {
  resultCount?: number;
  results?: ItunesResult[];
}

const DEFAULT_REQUEST_TIMEOUT_MS = 6000;
const DEFAULT_SEARCH_LIMIT = 5;

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

function isUsablePreview(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^https:\/\//u.test(value);
}

export class ItunesAudioProvider implements AudioPreviewProviderPort {
  private readonly apiBaseUrl: string;
  private readonly fetchFn: ItunesFetchFn;
  private readonly requestTimeoutMs: number;
  private readonly searchLimit: number;

  constructor(config: ItunesAudioProviderConfig) {
    this.apiBaseUrl = config.apiBaseUrl.replace(/\/+$/u, '');
    this.fetchFn = config.fetchFn ?? fetch;
    this.requestTimeoutMs = config.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.searchLimit = config.searchLimit ?? DEFAULT_SEARCH_LIMIT;
  }

  async search(query: AudioPreviewQueryInput): Promise<AudioPreview | null> {
    const body = await this.requestJson(this.buildSearchUrl(query.title));
    if (body === null) return null;

    const results = (body as ItunesResponse).results ?? [];
    for (const result of results) {
      if (isUsablePreview(result.previewUrl)) {
        return {
          previewUrl: result.previewUrl,
          trackName: result.trackName ?? null,
          artistName: result.artistName ?? null,
        };
      }
    }
    return null;
  }

  private buildSearchUrl(title: string): string {
    const url = new URL(`${this.apiBaseUrl}/search`);
    url.searchParams.set('term', `${title} soundtrack`);
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', 'song');
    url.searchParams.set('limit', String(this.searchLimit));
    return url.toString();
  }

  /** Time-bounded GET returning parsed JSON, or null on any failure. */
  private async requestJson(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      const response = await this.fetchFn(url, { signal: controller.signal });
      if (!response.ok) return null;
      return await response.json();
    } catch (error) {
      // Timeout or network-level failure — both non-fatal for a best-effort
      // audio lookup. `isAbortError` is checked only to keep the intent clear;
      // every branch returns null.
      void isAbortError(error);
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }
}
