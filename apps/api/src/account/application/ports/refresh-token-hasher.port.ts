/**
 * Single source of truth for the refresh-token hasher port. Previously
 * declared identically as `LoginRefreshTokenHasherPort`,
 * `RefreshTokenHasherPort` and `LogoutRefreshTokenHasherPort` in the
 * login/refresh/logout use-cases respectively — three copies of the same
 * one-method contract. All three now import this shared definition.
 */
export interface RefreshTokenHasherPort {
  hash(token: string): string;
}
