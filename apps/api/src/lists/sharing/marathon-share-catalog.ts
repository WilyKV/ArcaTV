import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { countMarathonViewing, sharedPosterPathSchema, summarizeMarathonDuration, type MarathonShareTarget, type SharedMarathon } from '@arcatv/shared';

import { PrismaService } from '../../common/prisma/prisma.service.js';

type CatalogTarget = { showId: string } | { movieId: string } | { seasonId: string };

function viewingUnits(episodes: readonly { airDate: Date | null; runtimeMinutes: number | null }[], now: Date) {
  return countMarathonViewing(episodes.filter((episode) => episode.airDate === null || episode.airDate <= now).map(
    ({ runtimeMinutes }) => ({ runtimeMinutes, watched: false }),
  ));
}

@Injectable()
export class MarathonShareCatalog {
  constructor(private readonly prisma: PrismaService) {}

  async withPosters(items: SharedMarathon['items']): Promise<SharedMarathon['items']> {
    if (items.length === 0) return items;
    const showIds = new Set<number>();
    const movieIds = new Set<number>();
    const seasons = new Set<number>();
    for (const item of items) {
      (item.mediaType === 'show' ? showIds : movieIds).add(item.tmdbId);
      if (item.seasonNumber !== undefined) seasons.add(item.seasonNumber);
    }

    const [shows, movies] = await Promise.all([
      this.prisma.show.findMany({
        where: { tmdbId: { in: [...showIds] } },
        select: { tmdbId: true, posterPath: true, seasons: {
          where: { seasonNumber: { in: [...seasons] } },
          select: { seasonNumber: true, posterPath: true },
        } },
      }),
      this.prisma.movie.findMany({
        where: { tmdbId: { in: [...movieIds] } }, select: { tmdbId: true, posterPath: true },
      }),
    ]);
    const showById = new Map(shows.map((show) => [show.tmdbId, show]));
    const movieById = new Map(movies.map((movie) => [movie.tmdbId, movie.posterPath]));
    return items.map((item) => {
      const show = item.mediaType === 'show' ? showById.get(item.tmdbId) : undefined;
      const season = show?.seasons.find(({ seasonNumber }) => seasonNumber === item.seasonNumber);
      const seriesPath = sharedPosterPathSchema.safeParse(show?.posterPath).data;
      const posterPath = item.mediaType === 'movie' ? sharedPosterPathSchema.safeParse(movieById.get(item.tmdbId)).data
        : sharedPosterPathSchema.safeParse(season?.posterPath).data ?? seriesPath;
      return posterPath === undefined ? item : { ...item, posterPath };
    });
  }

  async resolve(entries: readonly MarathonShareTarget[]): Promise<{
    items: SharedMarathon['items'];
    duration: SharedMarathon['duration'];
    targets: CatalogTarget[];
  }> {
    const showIds = new Set<number>();
    const movieIds = new Set<number>();
    const seen = new Set<string>();
    for (const entry of entries) {
      if (entry.mediaType === 'movie' && entry.seasonNumber !== undefined) throw new BadRequestException('Only a series may have a season.');
      const key = `${entry.mediaType}:${entry.tmdbId}:${entry.seasonNumber ?? 'all'}`;
      if (seen.has(key)) throw new BadRequestException('A marathon cannot contain a duplicate entry.');
      seen.add(key);
      (entry.mediaType === 'show' ? showIds : movieIds).add(entry.tmdbId);
    }

    const [shows, movies] = await Promise.all([
      this.prisma.show.findMany({
        where: { tmdbId: { in: [...showIds] } },
        select: { id: true, tmdbId: true, title: true, seasons: { select: {
          id: true, seasonNumber: true, episodes: { select: { airDate: true, runtimeMinutes: true } },
        } } },
      }),
      this.prisma.movie.findMany({
        where: { tmdbId: { in: [...movieIds] } },
        select: { id: true, tmdbId: true, title: true, runtimeMinutes: true },
      }),
    ]);
    const showById = new Map(shows.map((show) => [show.tmdbId, show]));
    const movieById = new Map(movies.map((movie) => [movie.tmdbId, movie]));
    const now = new Date();
    const resolved = entries.map((entry) => {
      if (entry.mediaType === 'movie') {
        const movie = movieById.get(entry.tmdbId);
        if (!movie) throw new NotFoundException('One title is no longer available.');
        return {
          title: movie.title, target: { movieId: movie.id },
          viewing: countMarathonViewing([{ runtimeMinutes: movie.runtimeMinutes, watched: false }]),
        };
      }

      const show = showById.get(entry.tmdbId);
      if (!show) throw new NotFoundException('One title is no longer available.');
      if (entry.seasonNumber === undefined) {
        return { title: show.title, target: { showId: show.id }, viewing: viewingUnits(show.seasons.flatMap((season) => season.episodes), now) };
      }
      const season = show.seasons.find((item) => item.seasonNumber === entry.seasonNumber);
      if (!season) throw new NotFoundException('One season is no longer available.');
      return { title: show.title, target: { seasonId: season.id }, viewing: viewingUnits(season.episodes, now) };
    });

    return {
      items: entries.map((entry, index) => ({
        mediaType: entry.mediaType, tmdbId: entry.tmdbId,
        ...(entry.seasonNumber !== undefined ? { seasonNumber: entry.seasonNumber } : {}),
        title: resolved[index]!.title.slice(0, 512),
      })),
      targets: resolved.map(({ target }) => target),
      duration: summarizeMarathonDuration(resolved.map(({ viewing }) => viewing)),
    };
  }
}
