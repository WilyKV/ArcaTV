import { describe, expect, it } from '@jest/globals';

import { base32Decode, base32Encode, buildOtpauthUri, generateBase32Secret, generateTotp, verifyTotp } from './totp.js';

// RFC 6238 Appendix B reference secret ("12345678901234567890"), SHA-1.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

describe('base32', () => {
  it('round-trips arbitrary bytes', () => {
    const buffer = Buffer.from('12345678901234567890', 'ascii');
    expect(base32Decode(base32Encode(buffer)).equals(buffer)).toBe(true);
  });

  it('generates a non-empty random secret', () => {
    expect(generateBase32Secret().length).toBeGreaterThan(0);
    expect(generateBase32Secret()).not.toBe(generateBase32Secret());
  });
});

describe('generateTotp (RFC 6238 SHA-1 test vectors, 6-digit)', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('matches the reference code at T=%i', (seconds, expected) => {
    expect(generateTotp(RFC_SECRET, new Date(seconds * 1000))).toBe(expected);
  });
});

describe('verifyTotp', () => {
  const now = new Date(59 * 1000);

  it('accepts the current code', () => {
    expect(verifyTotp(RFC_SECRET, '287082', now)).toBe(true);
  });

  it('accepts a code from the adjacent step within the skew window', () => {
    const previousStepCode = generateTotp(RFC_SECRET, new Date((59 - 30) * 1000));
    expect(verifyTotp(RFC_SECRET, previousStepCode, now)).toBe(true);
  });

  it('rejects a wrong code and malformed input', () => {
    expect(verifyTotp(RFC_SECRET, '000000', now)).toBe(false);
    expect(verifyTotp(RFC_SECRET, 'abc', now)).toBe(false);
    expect(verifyTotp(RFC_SECRET, '12345', now)).toBe(false);
  });

  it('rejects a code outside the skew window', () => {
    const farCode = generateTotp(RFC_SECRET, new Date((59 + 300) * 1000));
    expect(verifyTotp(RFC_SECRET, farCode, now)).toBe(false);
  });
});

describe('buildOtpauthUri', () => {
  it('builds a scannable otpauth URI with issuer + secret', () => {
    const uri = buildOtpauthUri('ABCDEF', 'jane@arcatv.test', 'ArcaTV');
    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain('ArcaTV');
    expect(uri).toContain('secret=ABCDEF');
    expect(uri).toContain('issuer=ArcaTV');
  });
});
