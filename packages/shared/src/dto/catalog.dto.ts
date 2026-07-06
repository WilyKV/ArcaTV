import type {
  AmbiguousResult,
  EpisodeFiche,
  MatchCandidate,
  MatchedResult,
  MatchResult,
  MediaSearchResult,
  MovieFiche,
  NotFoundResult,
  ProviderErrorResult,
  SeasonFiche,
  ShowFiche,
} from '../contracts/catalog.contract.js';

/** DTO aliases re-exported for consumers that prefer importing from `dto/`. */
export type MediaSearchResultDto = MediaSearchResult;
export type ShowFicheDto = ShowFiche;
export type SeasonFicheDto = SeasonFiche;
export type EpisodeFicheDto = EpisodeFiche;
export type MovieFicheDto = MovieFiche;
export type MatchCandidateDto = MatchCandidate;
export type MatchResultDto = MatchResult;
export type MatchedResultDto = MatchedResult;
export type AmbiguousResultDto = AmbiguousResult;
export type NotFoundResultDto = NotFoundResult;
export type ProviderErrorResultDto = ProviderErrorResult;
