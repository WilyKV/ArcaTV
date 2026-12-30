import type { ListItemViewing } from '@arcatv/shared';

import { assertOwnedList } from '../assert-owned-list.js';
import type { ListRecord } from '../list.js';

/**
 * Backs `GET /api/v1/lists/:listId` — one list's full detail, with its
 * items sorted by `position` ASCENDING (0..n-1).
 *
 * CRITICAL, DELIBERATE ASYMMETRY vs. `AddListItemUseCase`: this use case is
 * READ-ONLY. It NEVER calls `GetOrSyncShowUseCase`/`GetMovieDetailsUseCase`
 * — it enriches strictly from whatever show/movie metadata is ALREADY
 * cached locally.
 */

export interface ListItemRow {
  itemId: string;
  mediaType: 'show' | 'movie';
  tmdbId: number;
  title: string;
  frenchTitle?: string;
  seasonNumber?: number;
  viewing?: ListItemViewing;
  posterPath: string | null;
  position: number;
  addedAt: Date;
}

export interface GetListRepositoryPort {
  findById(listId: string, userId: string): Promise<ListRecord | null>;
}

export interface GetListItemsReaderPort {
  /** MUST scope by listId and apply `ORDER BY position ASC` itself. */
  findAllForList(listId: string, userId: string): Promise<ListItemRow[]>;
}

export interface GetListUseCaseDeps {
  listRepository: GetListRepositoryPort;
  listItemsReader: GetListItemsReaderPort;
}

export interface GetListInput {
  userId: string;
  listId: string;
}

export interface GetListResult {
  list: ListRecord;
  items: ListItemRow[];
}

export class GetListUseCase {
  constructor(private readonly deps: GetListUseCaseDeps) {}

  async execute(input: GetListInput): Promise<GetListResult> {
    const list = await this.deps.listRepository.findById(input.listId, input.userId);
    assertOwnedList(list, input.userId);
    const items = await this.deps.listItemsReader.findAllForList(input.listId, input.userId);
    return { list, items };
  }
}
