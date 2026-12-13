import { randomInt } from 'node:crypto';

import type { ReferralCodeGeneratorPort } from '../application/ports/referral-code-generator.port.js';

/**
 * Generates an 8-character referral code from an unambiguous uppercase alphabet
 * (no 0/O/1/I/L) using CSPRNG `randomInt`. 8 chars over a 30-symbol alphabet is
 * ~30^8 ≈ 6.5e11 space — collisions are handled by the caller's retry loop.
 */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

export class CryptoReferralCodeGenerator implements ReferralCodeGeneratorPort {
  generate(): string {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i += 1) {
      code += ALPHABET[randomInt(ALPHABET.length)];
    }
    return code;
  }
}
