import type {
  AmbiguousResult,
  CatalogSearchType,
  CatalogTmdbIdParam,
  EpisodeFiche,
  MatchCandidate,
  MatchedResult,
  MatchResult,
  MediaSearchResult,
  MovieAggregate,
  MovieFiche,
  NotFoundResult,
  ProviderErrorResult,
  SearchCatalogQuery,
  SearchCatalogResult,
  SeasonFiche,
  ShowAggregate,
  ShowFiche,
  ShowSeasonAggregate,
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

/** DTO aliases for the catalog HTTP endpoints (search, show/movie fiches). */
export type CatalogSearchTypeDto = CatalogSearchType;
export type SearchCatalogQueryDto = SearchCatalogQuery;
export type SearchCatalogResultDto = SearchCatalogResult;
export type CatalogTmdbIdParamDto = CatalogTmdbIdParam;
export type ShowSeasonAggregateDto = ShowSeasonAggregate;
export type ShowAggregateDto = ShowAggregate;
export type MovieAggregateDto = MovieAggregate;
