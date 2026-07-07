import type { RatingTargetType } from '@bingelog/shared';

/**
 * Backs `GET /api/v1/ratings`. Mirrors
 * apps/api/src/tracking/application/use-cases/list-library.use-case.ts's
 * pagination shape: `userId` is threaded straight through to the repository
 * on EVERY call. `ratingReader.findPage` owns scoping, the optional
 * `targetType` filter, and a STABLE sort (updatedAt DESC); this use-case
 * trusts its ordering verbatim and never re-sorts `items` itself.
 *
 * The optional `tmdbId`/`showTmdbId`/`seasonNumber`/`episodeNumber`/
 * `createdAt` fields on `RatingRow` let the controller build the full
 * `ratingResponseSchema` shape for each item without a second per-row
 * round-trip — only populated by the repository, never read or written by
 * this use-case itself.
 */
export interface RatingRow {
  id: string;
  targetType: RatingTargetType;
  score: number;
  comment: string | null;
  updatedAt: Date;
  tmdbId?: number;
  showTmdbId?: number;
  seasonNumber?: number;
  episodeNumber?: number;
  createdAt?: Date;
}

export interface ListRatingsReaderPort {
  findPage(input: {
    userId: string;
    targetType?: RatingTargetType;
    page: number;
    pageSize: number;
  }): Promise<{ items: RatingRow[]; totalItems: number }>;
}

export interface ListRatingsUseCaseDeps {
  ratingReader: ListRatingsReaderPort;
}

export interface ListRatingsInput {
  userId: string;
  targetType?: RatingTargetType;
  page: number;
  pageSize: number;
}

export interface ListRatingsResult {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  items: RatingRow[];
}

export class ListRatingsUseCase {
  constructor(private readonly deps: ListRatingsUseCaseDeps) {}

  async execute(input: ListRatingsInput): Promise<ListRatingsResult> {
    const { items, totalItems } = await this.deps.ratingReader.findPage({
      userId: input.userId,
      ...(input.targetType !== undefined ? { targetType: input.targetType } : {}),
      page: input.page,
      pageSize: input.pageSize,
    });

    return {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / input.pageSize),
      items,
    };
  }
}
