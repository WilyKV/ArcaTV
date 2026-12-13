import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import type { FileHasherPort } from '../application/ports/file-hasher.port.js';

/**
 * Deterministic content hash of an uploaded GDPR export file — mirrors
 * `Sha256RefreshTokenHasher` (same primitive, `createHash('sha256').update(
 * ...).digest('hex')`), applied to a `Buffer` (a whole file) instead of a
 * token string.
 */
@Injectable()
export class Sha256FileHasher implements FileHasherPort {
  sha256(data: Buffer): string {
    return createHash('sha256').update(data).digest('hex');
  }
}
