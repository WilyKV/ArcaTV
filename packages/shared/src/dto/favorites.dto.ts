import type {
  AddFavorite,
  FavoriteIdParam,
  FavoriteMediaType,
  FavoriteResponse,
  ListFavoritesResponse,
} from '../contracts/favorites.contract.js';

/** DTO aliases re-exported for consumers that prefer importing from `dto/`. */
export type FavoriteMediaTypeDto = FavoriteMediaType;
export type AddFavoriteDto = AddFavorite;
export type FavoriteResponseDto = FavoriteResponse;
export type FavoriteIdParamDto = FavoriteIdParam;
export type ListFavoritesResponseDto = ListFavoritesResponse;
