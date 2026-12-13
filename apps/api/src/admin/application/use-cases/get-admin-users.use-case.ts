import type { AdminUser, AdminUsersResponse } from '@arcatv/shared';

export interface AdminUsersReaderPort {
  listUsers(input: { search?: string; page: number; pageSize: number }): Promise<{ items: AdminUser[]; totalItems: number }>;
}

export interface GetAdminUsersInput {
  search?: string;
  page: number;
  pageSize: number;
}

/** Backs GET /admin/users — paginated user directory with content counts. */
export class GetAdminUsersUseCase {
  constructor(private readonly deps: { reader: AdminUsersReaderPort }) {}

  async execute(input: GetAdminUsersInput): Promise<AdminUsersResponse> {
    const { items, totalItems } = await this.deps.reader.listUsers({
      ...(input.search !== undefined ? { search: input.search } : {}),
      page: input.page,
      pageSize: input.pageSize,
    });
    return {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / input.pageSize),
      items,
    };
  }
}
