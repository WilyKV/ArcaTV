import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * RFC 6238 TOTP (SHA-1, 30s step, 6 digits) + RFC 4648 base32, hand-rolled on
 * node:crypto so no third-party dependency is added. Pure/deterministic given
 * an explicit `forTime`, so it is unit-tested against the RFC test vectors
 * (see totp.spec.ts). Used by the account 2FA use-cases and login enforcement.
 */
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;

/** Cryptographically-random base32 secret (default 20 bytes = 160 bits, RFC 4226 recommendation). */
export function generateBase32Secret(byteLength = 20): string {
  return base32Encode(randomBytes(byteLength));
}

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(secret: string): Buffer {
  const normalized = secret.replace(/=+$/u, '').toUpperCase().replace(/\s/gu, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of normalized) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function hotp(secret: string, counter: number): string {
  const counterBuffer = Buffer.alloc(8);
  // 64-bit big-endian counter (write the low 32 bits; the high bits stay 0 for
  // any realistic time — matching every authenticator app's behaviour).
  counterBuffer.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  counterBuffer.writeUInt32BE(counter >>> 0, 4);

  const digest = createHmac('sha1', base32Decode(secret)).update(counterBuffer).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff);
  return (binary % 10 ** TOTP_DIGITS).toString().padStart(TOTP_DIGITS, '0');
}

export function generateTotp(secret: string, forTime: Date): string {
  return hotp(secret, Math.floor(forTime.getTime() / 1000 / TOTP_STEP_SECONDS));
}

/**
 * Constant-time verification of a candidate 6-digit code, accepting the codes
 * for the `window` steps on either side of `now` (default ±1) to tolerate clock
 * skew between the user's authenticator and this server.
 */
export function verifyTotp(secret: string, code: string, now: Date, window = 1): boolean {
  const cleaned = code.replace(/\s/gu, '');
  if (!/^\d{6}$/u.test(cleaned)) return false;
  const currentStep = Math.floor(now.getTime() / 1000 / TOTP_STEP_SECONDS);
  for (let offset = -window; offset <= window; offset += 1) {
    const expected = hotp(secret, currentStep + offset);
    if (expected.length === cleaned.length && timingSafeEqual(Buffer.from(expected), Buffer.from(cleaned))) {
      return true;
    }
  }
  return false;
}

export function buildOtpauthUri(secret: string, label: string, issuer: string): string {
  const encodedLabel = encodeURIComponent(`${issuer}:${label}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: String(TOTP_DIGITS), period: String(TOTP_STEP_SECONDS) });
  return `otpauth://totp/${encodedLabel}?${params.toString()}`;
}
