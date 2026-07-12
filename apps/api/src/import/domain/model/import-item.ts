import type { ListItemMediaType } from '@bingelog/shared';

/**
 * Pure domain model — no I/O, no Prisma, no NestJS DI. A normalized,
 * discriminated result of parsing one row of TV Time's GDPR export
 * (`tracking-prod-records-v2.csv`), produced by
 * `../parsing/tracking-v2.parser.ts` (docs/import-schema.md §3.1).
 *
 * Every row of the source file maps to exactly one variant: a row that
 * matches a known kind but is missing required data becomes `invalid`
 * (reported, never silently dropped — InitialPrompt.md §5 "robustesse").
 */
export type ImportItem =
  | {
      kind: 'watched-episode';
      rowNumber: number;
      showTvdbId: number;
      seriesName: string;
      seasonNumber: number;
      episodeNumber: number;
      episodeTvdbId: number | null;
      watchedAt: string | null;
    }
  | {
      kind: 'followed-series';
      rowNumber: number;
      showTvdbId: number;
      seriesName: string;
      status: 'following' | 'archived' | 'for-later';
      followedAt: string | null;
    }
  | {
      kind: 'watched-movie';
      rowNumber: number;
      movieName: string;
      releaseYear: number | null;
      watchCount: number;
      movieType: string;
    }
  | {
      kind: 'favorited-series';
      rowNumber: number;
      showTvdbId: number;
      seriesName: string;
    }
  | { kind: 'rated-movie'; rowNumber: number; movieName: string; score: number }
  | {
      kind: 'rated-episode';
      rowNumber: number;
      seriesName: string;
      seasonNumber: number;
      episodeNumber: number;
      score: number;
    }
  | {
      kind: 'list-collection';
      rowNumber: number;
      lists: Array<{
        name: string;
        items: Array<{ mediaType: ListItemMediaType; tvdbId: number }>;
      }>;
    }
  | { kind: 'ignored'; rowNumber: number; reason: string }
  | { kind: 'unknown'; rowNumber: number; keyPrefix: string }
  | { kind: 'invalid'; rowNumber: number; reason: string };
