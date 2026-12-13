/**
 * Single source of truth for the public (non-sensitive) shape of a user
 * account, as returned by the register/create flow. Previously redeclared
 * independently in register.use-case.ts and prisma-user.repository.ts.
 */
export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}
