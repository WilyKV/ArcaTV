import type {
  ListRatingsQuery,
  ListRatingsResponse,
  RatingByTargetQuery,
  RatingIdParam,
  RatingResponse,
  RatingTarget,
  RatingTargetType,
  UpsertRating,
} from '../contracts/ratings.contract.js';

/** DTO aliases re-exported for consumers that prefer importing from `dto/`. */
export type RatingTargetTypeDto = RatingTargetType;
export type RatingTargetDto = RatingTarget;
export type UpsertRatingDto = UpsertRating;
export type RatingResponseDto = RatingResponse;
export type RatingIdParamDto = RatingIdParam;
export type RatingByTargetQueryDto = RatingByTargetQuery;
export type ListRatingsQueryDto = ListRatingsQuery;
export type ListRatingsResponseDto = ListRatingsResponse;
