import { randomUUID } from 'node:crypto';

import type { IdGeneratorPort } from '../application/ports/id-generator.port.js';

/** `node:crypto`-backed implementation of IdGeneratorPort (RFC 4122 v4 UUIDs). */
export class NodeCryptoIdGenerator implements IdGeneratorPort {
  generate(): string {
    return randomUUID();
  }
}
