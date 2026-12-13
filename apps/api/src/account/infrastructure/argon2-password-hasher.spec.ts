import { describe, expect, it } from '@jest/globals';

import { Argon2PasswordHasher } from './argon2-password-hasher.js';

/**
 * Real argon2id hashing, no mocks — this is CPU-bound, not I/O, so it stays
 * in the fast unit-test suite (InitialPrompt.md §6: "hachage mot de passe
 * argon2id"). Cost parameters are lowered from secure production defaults
 * purely to keep this suite fast; production wiring must use
 * OWASP-recommended cost parameters, not these test values.
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   class Argon2PasswordHasher {
 *     constructor(config?: { memoryCost?: number; timeCost?: number; parallelism?: number });
 *     hash(plain: string): Promise<string>;
 *     verify(hash: string, plain: string): Promise<boolean>;
 *   }
 */
function testHasher(): Argon2PasswordHasher {
  return new Argon2PasswordHasher({ memoryCost: 4096, timeCost: 2, parallelism: 1 });
}

describe('Argon2PasswordHasher', () => {
  it(
    'produces an argon2id-tagged hash string',
    async () => {
      const hash = await testHasher().hash('Correct-Horse-9!');

      expect(hash).toMatch(/^\$argon2id\$/);
    },
    10_000,
  );

  it(
    'never returns the plaintext password as, or within, the hash',
    async () => {
      const plain = 'Correct-Horse-9!';
      const hash = await testHasher().hash(plain);

      expect(hash).not.toBe(plain);
      expect(hash).not.toContain(plain);
    },
    10_000,
  );

  it(
    'salts each hash, so hashing the same password twice yields two different hashes',
    async () => {
      const hasher = testHasher();

      const [first, second] = await Promise.all([
        hasher.hash('Correct-Horse-9!'),
        hasher.hash('Correct-Horse-9!'),
      ]);

      expect(first).not.toBe(second);
    },
    10_000,
  );

  it(
    'verify() resolves true for the correct password against its own hash',
    async () => {
      const hasher = testHasher();
      const hash = await hasher.hash('Correct-Horse-9!');

      await expect(hasher.verify(hash, 'Correct-Horse-9!')).resolves.toBe(true);
    },
    10_000,
  );

  it(
    'verify() resolves false for an incorrect password',
    async () => {
      const hasher = testHasher();
      const hash = await hasher.hash('Correct-Horse-9!');

      await expect(hasher.verify(hash, 'wrong-password')).resolves.toBe(false);
    },
    10_000,
  );

  it(
    'verify() resolves false (rather than throwing) against a malformed/foreign hash',
    async () => {
      const hasher = testHasher();

      await expect(hasher.verify('not-an-argon2-hash', 'anything')).resolves.toBe(false);
    },
    10_000,
  );
});
