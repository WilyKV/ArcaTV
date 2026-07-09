import { describe, expect, it } from '@jest/globals';

import { Sha256FileHasher } from './sha256-file-hasher.js';

/**
 * Real SHA-256 hashing, no mocks — this is the deterministic content
 * checksum `CreateImportJobUseCase` uses as its idempotence key
 * (`ImportJob.fileChecksum`, `@@unique([userId, fileChecksum])` in
 * schema.prisma), so it must be tested against real, known vectors rather
 * than a mock. Mirrors the existing
 * `apps/api/src/account/infrastructure/sha256-refresh-token-hasher.ts`
 * (`createHash('sha256').update(...).digest('hex')`) — same primitive,
 * applied to a `Buffer` (a whole uploaded file) instead of a token string.
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   export class Sha256FileHasher implements FileHasherPort {
 *     sha256(data: Buffer): string;
 *   }
 */
describe('Sha256FileHasher', () => {
  it('produces a lower-case, 64-character hex digest', () => {
    const hasher = new Sha256FileHasher();

    const digest = hasher.sha256(Buffer.from('some file content'));

    expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('matches the well-known SHA-256 digest of an empty buffer', () => {
    const hasher = new Sha256FileHasher();

    const digest = hasher.sha256(Buffer.alloc(0));

    expect(digest).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('matches the well-known SHA-256 digest of the NIST test vector "abc"', () => {
    const hasher = new Sha256FileHasher();

    const digest = hasher.sha256(Buffer.from('abc'));

    expect(digest).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('is deterministic — hashing the exact same bytes twice yields the exact same digest', () => {
    const hasher = new Sha256FileHasher();
    const data = Buffer.from('tvtime-export.zip contents, not really a zip');

    const first = hasher.sha256(data);
    const second = hasher.sha256(data);

    expect(first).toBe(second);
  });

  it('produces different digests for different content', () => {
    const hasher = new Sha256FileHasher();

    const first = hasher.sha256(Buffer.from('content A'));
    const second = hasher.sha256(Buffer.from('content B'));

    expect(first).not.toBe(second);
  });

  it('is sensitive to every byte — a one-byte difference changes the whole digest (avalanche effect)', () => {
    const hasher = new Sha256FileHasher();

    const first = hasher.sha256(Buffer.from('tvtime-export-1.zip'));
    const second = hasher.sha256(Buffer.from('tvtime-export-2.zip'));

    expect(first).not.toBe(second);
  });
});
