import { Injectable } from '@nestjs/common';
import type { MovieFiche } from '@bingelog/shared';

import { toDate } from './date.util.js';
import { PrismaCatalogCacheRepository } from './prisma-catalog-cache.repository.js';

/**
 * Bridges the Prisma-backed cache repository to the `MovieFiche`-typed cache
 * port `GetMovieDetailsUseCase` expects — mirrors
 * get-or-sync-show-cache.adapter.ts's field-by-field mapping for movies.
 */
@Injectable()
export class GetMovieDetailsCacheAdapter {
  constructor(private readonly repository: PrismaCatalogCacheRepository) {}

  findByTmdbId(tmdbId: number) {
    return this.repository.findMovieByTmdbId(tmdbId);
  }

  upsertMovie(input: { tmdbId: number; data: MovieFiche }) {
    const { data } = input;
    return this.repository.upsertMovie({
      tmdbId: input.tmdbId,
      imdbId: data.imdbId,
      title: data.title,
      originalTitle: data.originalTitle,
      overview: data.overview,
      posterPath: data.posterPath,
      releaseDate: toDate(data.releaseDate),
      runtimeMinutes: data.runtimeMinutes,
    });
  }
}
