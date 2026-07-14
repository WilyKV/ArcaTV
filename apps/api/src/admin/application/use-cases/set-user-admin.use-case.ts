export interface SetUserAdminWriterPort {
  setAdmin(userId: string, isAdmin: boolean): Promise<boolean>;
}

export class AdminTargetUserNotFoundError extends Error {
  readonly code = 'ADMIN_USER_NOT_FOUND';
  constructor() {
    super('Target user not found');
    this.name = 'AdminTargetUserNotFoundError';
  }
}

/**
 * Backs PATCH /admin/users/:userId/admin — promote/demote a user (mirrors the
 * `admin:set` CLI). Rejects an unknown/deleted target rather than silently
 * succeeding, so the UI can surface a real error.
 */
export class SetUserAdminUseCase {
  constructor(private readonly deps: { writer: SetUserAdminWriterPort }) {}

  async execute(input: { userId: string; isAdmin: boolean }): Promise<void> {
    const ok = await this.deps.writer.setAdmin(input.userId, input.isAdmin);
    if (!ok) throw new AdminTargetUserNotFoundError();
  }
}
