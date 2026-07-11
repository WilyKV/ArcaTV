import type { LibrarySort, LibrarySortOrder, TrackStatus } from '@bingelog/shared';

import { deriveEffectiveStatus } from '../../domain/derive-effective-status.policy.js';
import { calculateShowProgress } from '../../domain/progress-policy.js';
import type { ProgressResult } from './get-progress.use-case.js';

/** Library overhaul v2 (L3) defaults — mirrors @bingelog/shared's libraryQuerySchema defaults. */
const DEFAULT_SORT: LibrarySort = 'updatedAt';
const DEFAULT_ORDER: LibrarySortOrder = 'desc';

/**
 * Backs `GET /api/v1/tracking/library`. `userId` is threaded straight
 * through to the repository on every call — there is no code path that
 * reads another user's rows. `libraryReader.findPage` owns scoping,
 * filtering and a STABLE sort; this use-case trusts its ordering verbatim
 * and never re-sorts `items` itself. Each row's progress is derived: a show
 * row goes through the same `calculateShowProgress` policy
 * `GetProgressUseCase` uses; a movie row's progress is its status alone.
 */

/**
 * `status` is a plain `string` here (not `@bingelog/shared`'s `TrackStatus`
 * literal union) — see `TrackedItemRecord.status`'s doc comment for why: the
 * literal narrowing happens once, at `tracking.controller.ts`'s
 * `libraryResponseSchema.parse()` boundary.
 */
export interface LibraryRow {
  trackedItemId: string;
  mediaType: 'show' | 'movie';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  status: string;
  watchedEpisodes: number | null;
  totalEpisodes: number | null;
  /**
   * The persisted user rating (1..10) DERIVED via a JOIN against the Ratings
   * module's `Rating` model (show-level for a show row, movie-level for a
   * movie row) — never denormalized onto `TrackedItem`. `null` when unrated.
   */
  rating: number | null;
  updatedAt: Date;
}

export interface ListLibraryReaderPort {
  findPage(input: {
    userId: string;
    status?: TrackStatus;
    search?: string;
    mediaType?: 'show' | 'movie';
    ratingMin?: number;
    sort: LibrarySort;
    order: LibrarySortOrder;
    page: number;
    pageSize: number;
  }): Promise<{ items: LibraryRow[]; totalItems: number }>;
}

export interface ListLibraryUseCaseDeps {
  libraryReader: ListLibraryReaderPort;
}

export interface ListLibraryInput {
  userId: string;
  status?: TrackStatus;
  search?: string;
  mediaType?: 'show' | 'movie';
  ratingMin?: number;
  sort?: LibrarySort;
  order?: LibrarySortOrder;
  page: number;
  pageSize: number;
}

export interface LibraryItemResult {
  trackedItemId: string;
  mediaType: 'show' | 'movie';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  status: string;
  /**
   * DERIVED, read-time projection of `status` (WATCHING <-> COMPLETED only) —
   * computed via `deriveEffectiveStatus`. `status` above is echoed untouched;
   * no write ever happens here. See derive-effective-status.policy.ts.
   */
  effectiveStatus: TrackStatus;
  progress: ProgressResult;
  rating: number | null;
  updatedAt: Date;
}

export interface ListLibraryResult {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  items: LibraryItemResult[];
}

function toProgress(row: LibraryRow): ProgressResult {
  if (row.mediaType === 'movie') {
    return { mediaType: 'movie', status: row.status };
  }
  return {
    mediaType: 'show',
    ...calculateShowProgress({ watchedEpisodes: row.watchedEpisodes ?? 0, totalEpisodes: row.totalEpisodes ?? 0 }),
  };
}

function toLibraryItem(row: LibraryRow): LibraryItemResult {
  return {
    trackedItemId: row.trackedItemId,
    mediaType: row.mediaType,
    tmdbId: row.tmdbId,
    title: row.title,
    posterPath: row.posterPath,
    status: row.status,
    effectiveStatus: deriveEffectiveStatus({
      status: row.status as TrackStatus,
      mediaType: row.mediaType,
      watchedEpisodes: row.watchedEpisodes ?? 0,
      totalEpisodes: row.totalEpisodes ?? 0,
    }),
    progress: toProgress(row),
    rating: row.rating,
    updatedAt: row.updatedAt,
  };
}

export class ListLibraryUseCase {
  constructor(private readonly deps: ListLibraryUseCaseDeps) {}

  async execute(input: ListLibraryInput): Promise<ListLibraryResult> {
    const { items, totalItems } = await this.deps.libraryReader.findPage({
      userId: input.userId,
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.search !== undefined ? { search: input.search } : {}),
      ...(input.mediaType !== undefined ? { mediaType: input.mediaType } : {}),
      ...(input.ratingMin !== undefined ? { ratingMin: input.ratingMin } : {}),
      sort: input.sort ?? DEFAULT_SORT,
      order: input.order ?? DEFAULT_ORDER,
      page: input.page,
      pageSize: input.pageSize,
    });
    return {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / input.pageSize),
      items: items.map((row) => toLibraryItem(row)),
    };
  }
}
