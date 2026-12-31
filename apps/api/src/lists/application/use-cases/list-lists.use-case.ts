import type { ListProgress } from '@arcatv/shared';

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
  createdAt: Date;
  updatedAt: Date;
}

export interface ListListsReaderPort {
  /**
   * Scoped by userId, ordered createdAt DESC. `itemCount` MUST be computed
   * WITHOUT an N+1 query per list.
   */
  findAllForUser(userId: string, includeProgress?: boolean): Promise<ListSummaryRow[]>;
}

export interface ListListsUseCaseDeps {
  listsReader: ListListsReaderPort;
}

export interface ListListsInput {
  userId: string;
  includeProgress?: boolean;
}

export interface ListSummaryResult {
  id: string;
  name: string;
  description: string | null;
  coverImage?: string;
  itemCount: number;
  progress?: ListProgress;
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
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ListListsUseCase {
  constructor(private readonly deps: ListListsUseCaseDeps) {}

  async execute(input: ListListsInput): Promise<ListListsResult> {
    const rows = input.includeProgress
      ? await this.deps.listsReader.findAllForUser(input.userId, true)
      : await this.deps.listsReader.findAllForUser(input.userId);
    return { items: rows.map((row) => toListSummary(row)) };
  }
}
