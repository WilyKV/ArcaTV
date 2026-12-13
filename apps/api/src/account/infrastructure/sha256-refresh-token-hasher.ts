import { createHash } from 'node:crypto';

/**
 * Deterministic, one-way hash of the raw refresh token for storage/lookup.
 * A refresh token is a high-entropy random value (not a password), so a
 * fast deterministic hash is appropriate here (unlike argon2id for
 * passwords) and lets us index/look it up by exact hash match.
 */
export class Sha256RefreshTokenHasher {
  hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
