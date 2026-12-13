import { describe, expect, it, jest } from '@jest/globals';

import type { AdminUser } from '@arcatv/shared';

import { GetAdminUsersUseCase, type AdminUsersReaderPort } from './get-admin-users.use-case.js';
import {
  AdminTargetUserNotFoundError,
  SetUserAdminUseCase,
  type SetUserAdminWriterPort,
} from './set-user-admin.use-case.js';

function buildAdminUser(overrides: Partial<AdminUser> = {}): AdminUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'user@arcatv.test',
    displayName: 'User',
    isAdmin: false,
    twoFactorEnabled: false,
    createdAt: '2026-07-01T00:00:00.000Z',
    deletedAt: null,
    counts: { trackedItems: 1, ratings: 2, lists: 0, favorites: 3 },
    ...overrides,
  };
}

describe('GetAdminUsersUseCase', () => {
  it('paginates: computes totalPages and echoes page/pageSize, forwarding the search filter', async () => {
    const listUsers = jest.fn<AdminUsersReaderPort['listUsers']>(() =>
      Promise.resolve({ items: [buildAdminUser()], totalItems: 45 }),
    );
    const result = await new GetAdminUsersUseCase({ reader: { listUsers } }).execute({ search: 'jane', page: 2, pageSize: 20 });

    expect(listUsers).toHaveBeenCalledWith({ search: 'jane', page: 2, pageSize: 20 });
    expect(result).toMatchObject({ page: 2, pageSize: 20, totalItems: 45, totalPages: 3 });
    expect(result.items).toHaveLength(1);
  });

  it('omits the search key entirely when no filter is given', async () => {
    const listUsers = jest.fn<AdminUsersReaderPort['listUsers']>(() => Promise.resolve({ items: [], totalItems: 0 }));
    await new GetAdminUsersUseCase({ reader: { listUsers } }).execute({ page: 1, pageSize: 20 });
    expect(listUsers).toHaveBeenCalledWith({ page: 1, pageSize: 20 });
  });
});

describe('SetUserAdminUseCase', () => {
  it('promotes/demotes via the writer', async () => {
    const setAdmin = jest.fn<SetUserAdminWriterPort['setAdmin']>(() => Promise.resolve(true));
    await new SetUserAdminUseCase({ writer: { setAdmin } }).execute({ userId: 'u1', isAdmin: true });
    expect(setAdmin).toHaveBeenCalledWith('u1', true);
  });

  it('throws AdminTargetUserNotFoundError when the target is unknown/deleted', async () => {
    const setAdmin = jest.fn<SetUserAdminWriterPort['setAdmin']>(() => Promise.resolve(false));
    await expect(
      new SetUserAdminUseCase({ writer: { setAdmin } }).execute({ userId: 'ghost', isAdmin: true }),
    ).rejects.toBeInstanceOf(AdminTargetUserNotFoundError);
  });
});
