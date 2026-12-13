import {
  assembleShowEpisodesView,
  type GetShowEpisodesViewEpisodesReaderPort,
  type GetShowEpisodesViewWatchReaderPort,
  type ShowEpisodesView,
} from './get-show-episodes-view.use-case.js';

/**
 * Backs `GET /api/v1/tracking/shows/:tmdbId/episodes` — the seasons/episodes
 * tree (pre-merged with the caller's watch status) for a show identified by
 * TMDB id, WITHOUT requiring the show to be in the user's library. This lets
 * a show fiche display and check off episodes before it is ever tracked
 * (episode watches are user-scoped and independent of any TrackedItem).
 *
 * The show is expected to already exist in the local catalog (the fiche's
 * get-or-sync ran first); an unknown tmdbId yields `{ seasons: [] }` rather
 * than a 404 — the same "empty is a valid state" convention as the movie/
 * untracked branches of the sibling use-case.
 */

export interface GetShowEpisodesViewByTmdbShowReaderPort {
  findShowIdByTmdbId(tmdbId: number): Promise<string | null>;
}

export interface GetShowEpisodesViewByTmdbUseCaseDeps {
  showReader: GetShowEpisodesViewByTmdbShowReaderPort;
  episodesReader: GetShowEpisodesViewEpisodesReaderPort;
  watchReader: GetShowEpisodesViewWatchReaderPort;
}

export interface GetShowEpisodesViewByTmdbInput {
  userId: string;
  tmdbId: number;
}

export class GetShowEpisodesViewByTmdbUseCase {
  constructor(private readonly deps: GetShowEpisodesViewByTmdbUseCaseDeps) {}

  async execute(input: GetShowEpisodesViewByTmdbInput): Promise<ShowEpisodesView> {
    const showId = await this.deps.showReader.findShowIdByTmdbId(input.tmdbId);
    if (showId === null) {
      return { seasons: [] };
    }
    const [rows, watchedEpisodeIds] = await Promise.all([
      this.deps.episodesReader.findEpisodesByShow(showId),
      this.deps.watchReader.findWatchedEpisodeIds(input.userId, showId),
    ]);
    return assembleShowEpisodesView(rows, watchedEpisodeIds);
  }
}
