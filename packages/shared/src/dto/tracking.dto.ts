import type {
  AddTrackedItem,
  BulkMarkWatchedResponse,
  EpisodeIdParam,
  EpisodeWatchResponse,
  LibraryItem,
  LibraryQuery,
  LibraryResponse,
  MarkEpisodeWatchedBody,
  MarkSeasonWatchedParam,
  MarkUpToEpisodeParam,
  MovieProgress,
  NextEpisodeResponse,
  NextEpisodeSummary,
  ProgressResponse,
  ShowProgress,
  TrackedItemIdParam,
  TrackedItemMediaType,
  TrackedItemResponse,
  UpdateTrackedItemStatus,
} from '../contracts/tracking.contract.js';

/** DTO aliases re-exported for consumers that prefer importing from `dto/`. */
export type TrackedItemMediaTypeDto = TrackedItemMediaType;
export type AddTrackedItemDto = AddTrackedItem;
export type TrackedItemResponseDto = TrackedItemResponse;
export type TrackedItemIdParamDto = TrackedItemIdParam;
export type UpdateTrackedItemStatusDto = UpdateTrackedItemStatus;
export type EpisodeIdParamDto = EpisodeIdParam;
export type MarkEpisodeWatchedBodyDto = MarkEpisodeWatchedBody;
export type EpisodeWatchResponseDto = EpisodeWatchResponse;
export type MarkSeasonWatchedParamDto = MarkSeasonWatchedParam;
export type MarkUpToEpisodeParamDto = MarkUpToEpisodeParam;
export type BulkMarkWatchedResponseDto = BulkMarkWatchedResponse;
export type ShowProgressDto = ShowProgress;
export type MovieProgressDto = MovieProgress;
export type ProgressResponseDto = ProgressResponse;
export type NextEpisodeSummaryDto = NextEpisodeSummary;
export type NextEpisodeResponseDto = NextEpisodeResponse;
export type LibraryQueryDto = LibraryQuery;
export type LibraryItemDto = LibraryItem;
export type LibraryResponseDto = LibraryResponse;
