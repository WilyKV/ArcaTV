import type { ListDuration, ListProgress } from '@arcatv/shared';

/**
 * Backs `GET /api/v1/lists` — a SUMMARY view (id/name/description/
 * itemCount), NOT each list's items (that's `GetListUseCase`'s job).
 */

export interface ListSummaryRow {
  listId: string;
  name: string;
  description: string | null;
  coverImage?: string;
  itemCount: number;
  progress?: ListProgress;
  duration?: ListDuration;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListListsReaderPort {
  /**
   * Scoped by userId, ordered createdAt DESC. `itemCount` MUST be computed
   * WITHOUT an N+1 query per list.
   */
  findAllForUser(userId: string, viewing?: ListViewingOptions): Promise<ListSummaryRow[]>;
}

export interface ListListsUseCaseDeps {
  listsReader: ListListsReaderPort;
}

export interface ListViewingOptions {
  includeProgress?: boolean;
  includeDuration?: boolean;
}

export interface ListListsInput extends ListViewingOptions {
  userId: string;
}

export interface ListSummaryResult {
  id: string;
  name: string;
  description: string | null;
  coverImage?: string;
  itemCount: number;
  progress?: ListProgress;
  duration?: ListDuration;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListListsResult {
  items: ListSummaryResult[];
}

function toListSummary(row: ListSummaryRow): ListSummaryResult {
  return {
    id: row.listId,
    name: row.name,
    description: row.description,
    ...(row.coverImage !== undefined ? { coverImage: row.coverImage } : {}),
    itemCount: row.itemCount,
    ...(row.progress !== undefined ? { progress: row.progress } : {}),
    ...(row.duration !== undefined ? { duration: row.duration } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ListListsUseCase {
  constructor(private readonly deps: ListListsUseCaseDeps) {}

  async execute(input: ListListsInput): Promise<ListListsResult> {
    const rows = input.includeProgress || input.includeDuration
      ? await this.deps.listsReader.findAllForUser(input.userId, {
        includeProgress: input.includeProgress === true, includeDuration: input.includeDuration === true,
      })
      : await this.deps.listsReader.findAllForUser(input.userId);
    return { items: rows.map((row) => toListSummary(row)) };
  }
}
